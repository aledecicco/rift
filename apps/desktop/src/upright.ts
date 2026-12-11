/** An upright video for a phone: what Instagram stories and reels, TikTok and Shorts all take. */
export const STORY = { width: 1080, height: 1920, fps: 30 };

/** The kinds of file a story can be cut to, best first: MP4 plays everywhere a phone shares to. */
export const KINDS = [
  { mime: "video/mp4;codecs=avc1.640028", extension: "mp4" },
  { mime: "video/mp4", extension: "mp4" },
  { mime: "video/webm;codecs=vp9", extension: "webm" },
  { mime: "video/webm", extension: "webm" },
] as const;

export type Kind = (typeof KINDS)[number];

/** The best kind this machine can record. */
export const pickKind = (supported: (mime: string) => boolean): Kind | null =>
  KINDS.find((k) => supported(k.mime)) ?? null;

/**
 * The upright slice of a `width` by `height` frame that fills a story: its full height around
 * the middle, where the camera holds the player. A frame already narrower keeps its width.
 */
export function slice(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const wanted = (height * STORY.width) / STORY.height;
  if (wanted <= width) return { x: (width - wanted) / 2, y: 0, width: wanted, height };
  const tall = (width * STORY.height) / STORY.width;
  return { x: 0, y: (height - tall) / 2, width, height: tall };
}

const STREAKS = ["Kill", "Double kill", "Triple kill", "Quadra kill", "Pentakill"];

/** What the game calls `kills` in one streak; a streak past five by its count. */
export const streakName = (kills: number): string | null =>
  kills < 1 ? null : (STREAKS[kills - 1] ?? `${kills} kills`);

export interface Caption {
  /** The champion. */
  title: string;
  /** The play, when Rift knows it. */
  line: string | null;
}

/** Draws the caption over the bottom of a story frame: a shade, the play, the champion, Rift's mark. */
export function drawCaption(ctx: CanvasRenderingContext2D, caption: Caption) {
  const { width, height } = STORY;
  const shade = ctx.createLinearGradient(0, height - 620, 0, height);
  shade.addColorStop(0, "rgba(12, 13, 18, 0)");
  shade.addColorStop(1, "rgba(12, 13, 18, 0.92)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, height - 620, width, 620);

  const display = '"Saira Condensed", "Bahnschrift", "Arial Narrow", sans-serif';
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#f4f4f6";
  ctx.font = `700 132px ${display}`;
  ctx.fillText(caption.title.toUpperCase(), 72, height - 250, width - 144);
  if (caption.line) {
    ctx.fillStyle = "#ff2d55";
    ctx.font = `700 64px ${display}`;
    ctx.fillText(caption.line.toUpperCase(), 72, height - 380, width - 144);
  }
  // Rift's mark: the score bug's red block.
  ctx.fillStyle = "#ff2d55";
  ctx.fillRect(72, height - 190, 148, 68);
  ctx.fillStyle = "#f4f4f6";
  ctx.font = `700 52px ${display}`;
  ctx.fillText("RIFT", 92, height - 138);
}

/**
 * Recuts a clip upright for a phone, in the window: plays it once, draws the middle slice of
 * each frame with the caption over it, and records that. Takes as long as the clip runs.
 */
export async function cutStory(
  clip: Blob,
  caption: Caption,
  onProgress?: (share: number) => void,
): Promise<{ video: Blob; extension: Kind["extension"] }> {
  const kind = pickKind((mime) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime));
  if (!kind) throw new Error("this machine cannot record video");
  const source = document.createElement("video");
  source.muted = true;
  source.playsInline = true;
  source.src = URL.createObjectURL(clip);
  try {
    await new Promise<void>((resolve, reject) => {
      source.onloadeddata = () => resolve();
      source.onerror = () => reject(new Error("the clip could not be read"));
    });
    await document.fonts?.ready;
    const canvas = document.createElement("canvas");
    canvas.width = STORY.width;
    canvas.height = STORY.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("this machine cannot draw video");
    const from = slice(source.videoWidth, source.videoHeight);
    const draw = () => {
      ctx.drawImage(source, from.x, from.y, from.width, from.height, 0, 0, STORY.width, STORY.height);
      drawCaption(ctx, caption);
    };
    draw();

    const recorder = new MediaRecorder(canvas.captureStream(STORY.fps), {
      mimeType: kind.mime,
      videoBitsPerSecond: 12_000_000,
    });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    const recorded = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("recording failed"));
    });
    let running = true;
    const frame = () => {
      if (!running) return;
      draw();
      if (Number.isFinite(source.duration) && source.duration > 0) onProgress?.(source.currentTime / source.duration);
      requestAnimationFrame(frame);
    };
    recorder.start();
    await source.play();
    frame();
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
    });
    running = false;
    draw();
    recorder.stop();
    await recorded;
    return { video: new Blob(parts, { type: kind.mime.split(";")[0] }), extension: kind.extension };
  } finally {
    URL.revokeObjectURL(source.src);
  }
}
