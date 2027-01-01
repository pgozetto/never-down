import "server-only";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { pipeline } from "node:stream/promises";
import { isPublic, publicLookup } from "./addresses";
import { UserError } from "./session";
import { checkVideo, reserveVideo } from "./videos";

const MAX_BYTES = 1024 ** 3;
const MAX_MS = 200_000; // Claude waits 240 seconds for an answer
const NO_LINK = "That link did not open. It must be a public https link straight to the video file";

async function open(link: string, signal: AbortSignal): Promise<{ res: IncomingMessage; url: URL }> {
  let url = URL.parse(link);
  for (let hop = 0; hop < 5; hop++) {
    const host = url?.hostname.replace(/^\[|\]$/g, "") ?? "";
    if (!url || url.protocol !== "https:" || (url.port && url.port !== "443") || url.username || url.password || (isIP(host) && !isPublic(host))) break;
    const to = url;
    const res = await new Promise<IncomingMessage>((done, fail) => https.get(to, { lookup: publicLookup, signal }, done).on("error", fail));
    if (res.statusCode === 200) return { res, url };
    res.destroy();
    if (!res.headers.location || ![301, 302, 303, 307, 308].includes(res.statusCode!)) break;
    url = URL.parse(res.headers.location, url);
  }
  throw new UserError(NO_LINK);
}

/** Copies a video from a public link into the private storage. */
export async function fetchVideo(userId: string, link: string) {
  const signal = AbortSignal.timeout(MAX_MS);
  try {
    const { res, url } = await open(link, signal);
    const size = Number(res.headers["content-length"]);
    const type = res.headers["content-type"]?.split(";")[0] ?? "";
    const problem = type.startsWith("text/") ? "That link opens a web page, not the video file itself"
      : !size ? "That site does not say how big the file is, so it cannot be copied" : size > MAX_BYTES ? "Videos from a link can be up to 1 GB" : null;
    if (problem) { res.destroy(); throw new UserError(problem); }
    const mov = type === "video/quicktime" || /\.mov$/i.test(url.pathname);
    const mime = mov ? "video/quicktime" : "video/mp4";
    const v = await reserveVideo(userId, { filename: (url.pathname.split("/").pop() || "video").slice(0, 255), mime, size, duration: null });
    const to = new URL(v.uploadUrl);
    const put = (to.protocol === "https:" ? https : http).request(to, { method: "PUT", headers: { "Content-Type": mime, "Content-Length": size }, signal });
    const saved = new Promise<number>((done, fail) => put.on("response", (r) => { r.resume(); done(r.statusCode!); }).on("error", fail));
    await Promise.all([pipeline(res, put), saved.then((s) => { if (s !== 200) throw new Error(`storage ${s}`); })]);
    return await checkVideo(userId, v.id);
  } catch (e) {
    if (e instanceof UserError) throw e;
    console.error("video link failed", e instanceof Error ? e.message : "unknown");
    throw new UserError(signal.aborted ? "Copying took too long. Use a smaller file, or upload it on the Claude page" : NO_LINK);
  }
}
