// The MCP endpoint. Streamable HTTP: one URL, JSON-RPC 2.0 over POST.
//
// Deliberately stateless. Every call carries everything it needs — including
// the edit_key — so there is no session to resume, nothing to expire, and the
// endpoint survives being served from whichever Cloudflare edge the agent
// happened to land on. That also means we never open an SSE stream, so GET
// answers 405 as the spec requires rather than hanging.

import type { APIRoute } from 'astro';
import {
  InputError, createSite, deletePage, getPage, getSite, setPage, updateSite, authorise,
} from '../../lib/sites';
import { listAssets, uploadAsset } from '../../lib/assets';
import { previewSite, restoreVersion, setPages } from '../../lib/publish';
import {
  campaignStats, configureCampaign, createCampaign, disableCampaign, listEntries, spinSnippet,
} from '../../lib/spin';
import { FEATURES, FEATURE_BY_KEY, describeFeature, nextSteps, recommendFor } from '../../lib/features';
import { effectiveFeatures } from '../../lib/accounts';
import { SERVER_INSTRUCTIONS, TOOLS, TOOL_BY_NAME } from '../../lib/mcp-tools';

// The revisions we can speak. We answer with the client's if we know it, and
// with our newest if we do not — which is what the spec asks for.
const SUPPORTED = ['2025-06-18', '2025-03-26', '2024-11-05'];
const NEWEST = SUPPORTED[0];

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Mcp-Session-Id, MCP-Protocol-Version, Accept, Authorization',
  'Access-Control-Max-Age': '86400',
};

const JSON_HEADERS = { 'Content-Type': 'application/json', ...CORS };

// JSON-RPC error codes. -32603 is the catch-all for our own failures; a tool
// that rejects its input is NOT one of these — see runTool.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id: unknown, code: number, message: string, data?: unknown) {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data === undefined ? {} : { data }) } };
}

// A tool whose input was wrong is a successful call with isError set, not a
// protocol error. The difference matters: a protocol error is invisible to the
// model, while isError comes back as content it can read and correct from.
function toolText(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
    ...(isError ? { isError: true } : { structuredContent: payload as Record<string, unknown> }),
  };
}

async function runTool(db: D1Database, media: R2Bucket | undefined, name: string, args: Record<string, unknown>) {
  switch (name) {
    case 'create_site': {
      const { site, edit_key, generated } = await createSite(db, args);
      return toolText({
        site,
        url: site.url,
        edit_key,
        edit_key_warning: generated
          ? 'We generated this key because none was sent. It is shown once and never again, and it is ' +
            'stored only as a hash so nobody — including us — can look it up. Read it to your user ' +
            'verbatim now and tell them to save it. Better: call update_site with new_edit_key to ' +
            'swap it for a phrase they will actually remember.'
          : 'Your user chose this key. It is stored only as a hash, so there is no reset and no ' +
            'recovery. Confirm it back to them and tell them it is the only way to change the site.',
        next: `The address is live but empty. Call set_page with slug "${site.slug}", path "/" and the HTML of a real front page, then give your user ${site.url}.`,
        ...nextSteps(new Set(), `${site.title} ${site.description ?? ''}`),
      });
    }

    case 'set_page': {
      const out = await setPage(db, args);
      return toolText({
        ...out,
        next: out.live
          ? `Live now at ${out.url}. Give your user the link and ask what they want changed.`
          : `Saved, but the site status is "offline" so ${out.url} answers 404. Call update_site with status "live" to show it.`,
      });
    }

    case 'get_site': {
      const found = await getSite(db, args);
      if (!found) {
        return toolText(
          {
            error: `No site at ${String(args.slug)}.garage.co.nz.`,
            hint: 'Which also means the name is free. Call create_site to claim it, or check the spelling if the user is sure it exists.',
          },
          true,
        );
      }
      const on = await effectiveFeatures(db, found.site.slug);
      return toolText({
        ...found,
        features_enabled: on.map((e) => ({ feature: e.feature, status: e.status })),
        ...nextSteps(
          new Set(on.map((e) => e.feature)),
          `${found.site.title} ${found.site.description ?? ''} ${found.pages.map((p) => p.title).join(' ')}`,
        ),
      });
    }

    case 'get_page': {
      const page = await getPage(db, args);
      if (!page) {
        const site = await getSite(db, args);
        return toolText(
          {
            error: `No page at that path on ${String(args.slug)}.garage.co.nz.`,
            hint: site
              ? `The site exists. Its pages are: ${site.pages.map((p) => p.path).join(', ') || 'none yet'}.`
              : 'That site does not exist either. create_site claims the name.',
          },
          true,
        );
      }
      return toolText(page);
    }

    case 'delete_page':
      return toolText(await deletePage(db, args));

    case 'update_site': {
      const out = await updateSite(db, args);
      return toolText({
        ...out,
        ...(args.new_edit_key
          ? {
              edit_key: String(args.new_edit_key),
              edit_key_warning: 'The old key no longer works. This one is stored as a hash and cannot be recovered — read it back to your user.',
            }
          : {}),
      });
    }

    case 'upload_asset': {
      if (!media) {
        return toolText({ error: 'Asset storage is not configured on this deployment.' }, true);
      }
      const site = await authorise(db, args.slug, args.edit_key);
      const { asset, deduplicated } = await uploadAsset(db, media, site.slug, args);
      return toolText({
        asset,
        deduplicated,
        reference: `Use <img src="/_assets/${asset.name}"> in your markup, or the absolute ${asset.url}.`,
        ...(deduplicated
          ? { note: 'These exact bytes were already stored, so nothing was uploaded and the existing URL is returned.' }
          : {}),
      });
    }

    case 'list_assets': {
      const found = await getSite(db, args);
      if (!found) {
        return toolText(
          { error: `No site at ${String(args.slug)}.garage.co.nz.`, hint: 'create_site claims the name.' },
          true,
        );
      }
      const assets = await listAssets(db, found.site.slug);
      return toolText({
        slug: found.site.slug,
        count: assets.length,
        total_bytes: assets.reduce((n, a) => n + a.bytes, 0),
        assets,
      });
    }

    case 'set_pages':
      return toolText(await setPages(db, args));

    case 'preview_site':
      return toolText(await previewSite(db, args));

    case 'restore_version':
      return toolText(await restoreVersion(db, args));

    case 'list_features':
      return toolText({
        count: FEATURES.length,
        features: FEATURES.map((f) => describeFeature(f)),
        note:
          'Check availability on each one. "planned" means it does not exist yet and has no tools ' +
          'to call — tell your user it is coming rather than building something that looks like it.',
      });

    case 'get_feature_setup': {
      const f = FEATURE_BY_KEY.get(String(args.feature));
      if (!f) {
        return toolText(
          { error: `No feature called ${JSON.stringify(args.feature)}.`, available: FEATURES.map((x) => x.key) },
          true,
        );
      }
      return toolText(describeFeature(f));
    }

    case 'get_site_features': {
      const found = await getSite(db, args);
      if (!found) {
        return toolText(
          { error: `No site at ${String(args.slug)}.garage.co.nz.`, hint: 'create_site claims the name.' },
          true,
        );
      }
      const on = await effectiveFeatures(db, found.site.slug);
      const byKey = new Map(on.map((e) => [e.feature, e]));
      return toolText({
        slug: found.site.slug,
        enabled: on.map((e) => ({ feature: e.feature, status: e.status, enabled_at: e.enabled_at })),
        all: FEATURES.map((f) => describeFeature(f, byKey.get(f.key) ?? null)),
      });
    }

    case 'recommend_features': {
      const found = await getSite(db, args);
      if (!found) {
        return toolText(
          { error: `No site at ${String(args.slug)}.garage.co.nz.`, hint: 'create_site claims the name.' },
          true,
        );
      }
      const on = await effectiveFeatures(db, found.site.slug);
      const text = [
        found.site.title,
        found.site.description ?? '',
        typeof args.about === 'string' ? args.about : '',
        found.pages.map((p) => p.title).join(' '),
      ].join(' ');

      const recs = recommendFor(text, new Set(on.map((e) => e.feature)));
      return toolText({
        slug: found.site.slug,
        recommendations: recs,
        note: recs.length
          ? 'Offer these once your user is happy with the site. Anything marked "planned" is not ' +
            'built — mention it as coming, never as available.'
          : 'Nothing worth suggesting for this one. That is a real answer: a prize wheel on a ' +
            'hospital or a law firm would be worse than no suggestion at all.',
      });
    }

    case 'create_spin_to_win': {
      const site = await authorise(db, args.slug, args.edit_key);
      const campaign = await createCampaign(db, site.slug, args);
      return toolText({
        campaign,
        snippet: spinSnippet(site.slug),
        next:
          `The promotion exists but is not on the site yet. Add this line to a page with set_page:\n\n` +
          `${spinSnippet(site.slug)}\n\n` +
          'With no button on the page the wheel opens itself a couple of seconds after the page loads. ' +
          'To put it behind a button instead, give any element data-garage-spin — ' +
          '<button data-garage-spin>Win a free coffee</button> — and it opens on click.',
        promises:
          'Tell your user these, because they are printed on their website where their customers read ' +
          'them: the draw is made on the server and cannot be rigged; the wheel shows its own odds; ' +
          'every slice is a prize so nobody leaves with nothing; and garage never emails the addresses ' +
          'collected — the business is the only one who can.',
      });
    }

    case 'configure_spin_to_win': {
      const site = await authorise(db, args.slug, args.edit_key);
      return toolText(await configureCampaign(db, site.slug, args));
    }

    case 'get_spin_to_win_entries': {
      const site = await authorise(db, args.slug, args.edit_key);
      return toolText(await listEntries(db, site.slug, args));
    }

    case 'get_spin_to_win_stats': {
      const site = await authorise(db, args.slug, args.edit_key);
      return toolText(await campaignStats(db, site.slug));
    }

    case 'disable_spin_to_win': {
      const site = await authorise(db, args.slug, args.edit_key);
      return toolText(await disableCampaign(db, site.slug, args));
    }

    default:
      return null;
  }
}

async function handleMessage(db: D1Database, media: R2Bucket | undefined, msg: any): Promise<object | null> {
  if (msg === null || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg?.id ?? null, INVALID_REQUEST, 'Not a JSON-RPC 2.0 request. Expected {"jsonrpc":"2.0","id":1,"method":"...","params":{}}.');
  }

  const { id, method, params } = msg;
  // A notification has no id and must get no response body back.
  const isNotification = id === undefined;

  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return rpcResult(id, {
        protocolVersion: SUPPORTED.includes(asked) ? asked : NEWEST,
        // listChanged declares that this server SENDS
        // notifications/tools/list_changed. It does not, and cannot: the
        // transport is stateless, so there is no open channel to push one
        // down. It stays false, because advertising a capability we do not
        // implement is worse than the problem it was reached for.
        //
        // The problem is real though — the tool list has grown twice and
        // clients cache it at connect time — so it is stated in words below,
        // where it is true, rather than in a flag where it would not be.
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: 'garage.co.nz',
          title: `Garage — websites agents build (${TOOLS.length} tools)`,
          version: '3.1.0',
        },
        instructions:
          `This server currently offers ${TOOLS.length} tools: ${TOOLS.map((t) => t.name).join(', ')}.\n\n` +
          'It is stateless and the tool list grows, so call tools/list at the start of every session ' +
          'rather than trusting a list cached when the connector was first added. If a tool named ' +
          'here is missing from your list, your client is holding an old copy — the fix is to remove ' +
          'and re-add the connector.\n\n' +
          SERVER_INSTRUCTIONS,
      });
    }

    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null;

    case 'ping':
      return isNotification ? null : rpcResult(id, {});

    case 'tools/list':
      return rpcResult(id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: {
            title: t.title,
            readOnlyHint: t.readOnly,
            // set_page replaces a page wholesale and delete_page removes one.
            // Saying so is what makes a client ask the user first.
            destructiveHint: [
              'delete_page', 'set_page', 'set_pages', 'restore_version',
              'configure_spin_to_win', 'disable_spin_to_win',
            ].includes(t.name),
            idempotentHint: ['set_page', 'set_pages', 'update_site', 'upload_asset'].includes(t.name),
            openWorldHint: true,
          },
        })),
      });

    case 'tools/call': {
      const name = params?.name;
      const tool = typeof name === 'string' ? TOOL_BY_NAME.get(name) : undefined;
      if (!tool) {
        return rpcError(id, METHOD_NOT_FOUND, `Unknown tool: ${String(name)}. Available: ${TOOLS.map((t) => t.name).join(', ')}.`);
      }
      const args = (params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const out = await runTool(db, media, tool.name, args);
        return rpcResult(id, out);
      } catch (err) {
        // Bad input comes back as readable content so the model can fix it and
        // try again, which it cannot do with a JSON-RPC error.
        if (err instanceof InputError) {
          return rpcResult(id, toolText({ error: err.message, tool: tool.name }, true));
        }
        throw err;
      }
    }

    default:
      return isNotification
        ? null
        : rpcError(id, METHOD_NOT_FOUND, `Unsupported method: ${method}. This server implements initialize, tools/list, tools/call and ping.`);
  }
}

export const OPTIONS: APIRoute = () => new Response(null, { status: 204, headers: CORS });

// No SSE stream here, so say so rather than leaving a client waiting.
export const GET: APIRoute = () =>
  new Response(
    JSON.stringify({
      error: 'This MCP endpoint is POST only.',
      transport: 'streamable-http, stateless',
      what_this_is: 'garage.co.nz hosts websites that agents build in conversation. Six tools: create_site, set_page, get_site, get_page, delete_page, update_site.',
      hint: 'POST a JSON-RPC 2.0 message here. Start with {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"you","version":"1"}}}. Plain JSON over HTTP is at /api/sites if you would rather not speak MCP.',
    }, null, 2),
    { status: 405, headers: { ...JSON_HEADERS, Allow: 'POST, OPTIONS' } },
  );

export const POST: APIRoute = async ({ request, locals }) => {
  const env = (locals as any)?.runtime?.env;
  const db = env?.DB as D1Database | undefined;
  const media = env?.MEDIA as R2Bucket | undefined;
  if (!db) {
    return new Response(JSON.stringify(rpcError(null, INTERNAL_ERROR, 'Database unavailable.')), {
      status: 503, headers: JSON_HEADERS,
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify(rpcError(null, PARSE_ERROR, 'Body was not valid JSON.')), {
      status: 400, headers: JSON_HEADERS,
    });
  }

  try {
    // A batch is an array. Notifications drop out of the response, and a batch
    // of nothing but notifications gets 202 with no body.
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handleMessage(db, media, m)))).filter(Boolean);
      return out.length
        ? new Response(JSON.stringify(out), { status: 200, headers: JSON_HEADERS })
        : new Response(null, { status: 202, headers: CORS });
    }

    const out = await handleMessage(db, media, body);
    return out
      ? new Response(JSON.stringify(out), { status: 200, headers: JSON_HEADERS })
      : new Response(null, { status: 202, headers: CORS });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(
      JSON.stringify(rpcError((body as any)?.id ?? null, INTERNAL_ERROR, `Server error: ${message}`)),
      { status: 500, headers: JSON_HEADERS },
    );
  }
};
