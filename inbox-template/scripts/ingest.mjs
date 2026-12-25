// Sends each reel folder to Reelpilot as a DRAFT. Nothing is approved or published from here.
// Folder layout:  inbox/<name>/video.mp4  +  inbox/<name>/post.json
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const base = process.env.REELPILOT_URL?.replace(/\/$/, "");
const key = process.env.REELPILOT_API_KEY;
const repo = process.env.GITHUB_REPOSITORY ?? "local";
if (!base || !key) {
  console.error("Set the REELPILOT_URL variable and the REELPILOT_API_KEY secret in this repo's Actions settings.");
  process.exit(1);
}

const auth = { Authorization: `Bearer ${key}` };
let failed = 0;

for (const folder of process.argv.slice(2)) {
  try {
    const meta = JSON.parse(await readFile(path.join(folder, "post.json"), "utf8"));
    const videoName = meta.video ?? "video.mp4";
    const videoPath = path.join(folder, videoName);
    const { size } = await stat(videoPath);
    const contentType = videoName.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4";

    // 1. Ask Reelpilot for a one-time upload URL
    const presignRes = await fetch(`${base}/api/uploads/presign`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ fileName: videoName, contentType, size }),
    });
    const presign = await presignRes.json();
    if (!presignRes.ok) throw new Error(`presign: ${presign.error ?? presignRes.status}`);

    // 2. Upload the video straight to storage
    const putRes = await fetch(presign.url, {
      method: "PUT",
      headers: presign.headers ?? { "Content-Type": contentType },
      body: await readFile(videoPath),
    });
    if (!putRes.ok) throw new Error(`upload: HTTP ${putRes.status}`);

    // 3. Create the draft. The folder name is the idempotency key: re-sending the same folder
    //    returns the existing draft instead of making a second one.
    const ingestRes = await fetch(`${base}/api/ingest`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        videoKey: presign.key,
        videoBytes: size,
        sourceRef: `${repo}:${folder}`,
        title: meta.title,
        caption: meta.caption ?? "",
        firstComment: meta.firstComment,
        scheduledAt: meta.scheduledAt,
        aiGenerated: meta.aiGenerated ?? true,
        igUsername: meta.igUsername,
      }),
    });
    const result = await ingestRes.json();
    if (!ingestRes.ok) throw new Error(`ingest: ${result.error ?? ingestRes.status}`);
    console.log(`${folder}: ${result.duplicate ? "already sent" : "draft created"} ${result.url ?? result.id}`);
  } catch (err) {
    failed++;
    console.error(`${folder}: FAILED ${err.message}`);
  }
}

process.exit(failed ? 1 : 0);
