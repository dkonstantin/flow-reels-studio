import React from "react";
import { Img, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, SURFACE } from "../theme";
import envelopeData from "../mouth_envelope.json";
import tl from "../timeline.json";

/**
 * Alexeev Avatar: 2D-персонаж с липсинком или живое видео спикера в кружке.
 */
export const Avatar: React.FC<{ size?: number; ring?: boolean; talking?: boolean; zoomFace?: boolean; platform?: "instagram" | "youtube" | "tiktok" | "other" | "clean" }> = ({
  size = 64,
  ring = true,
  talking = true,
  zoomFace = false,
  platform = "instagram"
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const ov = platform !== "instagram" ? (tl as any).platform_cta?.[platform] : null;
  const tlSpeaker = (tl as any).speaker_video as { enabled?: boolean; file?: string; zoom?: number; pos_x?: number; pos_y?: number } | undefined;
  const previewSpeaker = SURFACE.previewSpeakerVideo;
  const hasRealSpeaker = Boolean(tlSpeaker?.enabled || previewSpeaker?.enabled);
  if (!hasRealSpeaker && !SURFACE.characterEnabled) return null;

  if (hasRealSpeaker) {
    const z = Math.max(1, Math.min(3, Number(tlSpeaker?.zoom ?? previewSpeaker?.zoom ?? 1) || 1));
    const px = Math.max(0, Math.min(100, Number(tlSpeaker?.pos_x ?? previewSpeaker?.pos_x ?? 50)));
    const py = Math.max(0, Math.min(100, Number(tlSpeaker?.pos_y ?? previewSpeaker?.pos_y ?? 22)));
    const previewUrl = previewSpeaker?.preview_url || previewSpeaker?.image_url || "";
    const vidRel = (ov?.speaker_file as string | undefined) || tlSpeaker?.file || "videos/speaker_main.mp4";
    const showPlaceholder = Boolean(previewSpeaker?.preview_only && !previewUrl && !tlSpeaker?.enabled);
    const cropStyle: React.CSSProperties = {
      width: "100%",
      height: "100%",
      objectFit: "cover",
      objectPosition: `${px}% ${py}%`,
      ...(z > 1.001 ? { transform: `scale(${z})`, transformOrigin: `${px}% ${py}%` } : {}),
      display: "block",
    };

    return (
      <div data-wiz-target="speaker-video" style={{
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        boxShadow: ring ? `0 0 0 3px #fff, 0 4px 14px rgba(0,0,0,.20)` : undefined,
        background: showPlaceholder ? "#808084" : "#111116",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        position: "relative"
      }}>
        {showPlaceholder ? (
          <svg width={Math.round(size * 0.56)} height={Math.round(size * 0.56)} viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 21a8 8 0 0 0-16 0" />
            <circle cx="12" cy="8" r="4.5" />
          </svg>
        ) : previewUrl ? (
          <Img src={previewUrl} style={cropStyle} />
        ) : (
          <OffthreadVideo muted src={staticFile(vidRel)} style={cropStyle} />
        )}
      </div>
    );
  }

  const data = tl as typeof tl & { character_schedule?: [number, string][]; calibrated_poses?: string[] };
  const track = envelopeData as typeof envelopeData & { shapes?: string[] };
  const schedule = data.character_schedule || [];
  let pose = "1";
  for (const [start, id] of schedule) {
    if (frame / fps >= start) pose = id;
  }
  const startF = ov?.voice_start_frame ?? 0;
  let mouthVal = 0;
  if (talking) {
    if (ov && Array.isArray(ov.mouth_tail) && ov.mouth_tail.length && frame >= startF) {
      mouthVal = ov.mouth_tail[Math.min(frame - startF, ov.mouth_tail.length - 1)] ?? 0;
    } else {
      mouthVal = envelopeData.mouth[frame] ?? 0;
    }
  }
  const lvl = Math.min(8, Math.max(0, Math.round(mouthVal * 8)));

  const useTail = ov?.mouth_tail?.length && frame >= startF;
  const shape = talking && !useTail && data.calibrated_poses?.includes(pose) && track.shapes?.[frame];
  const sprite = `${schedule.length ? `pose${pose}` : "avatar"}_${shape || `mouth_${lvl}`}.png`;

  return (
    <div data-wiz-target="character" style={{
      width: size,
      height: size,
      borderRadius: "50%",
      overflow: "hidden",
      boxShadow: ring ? `0 0 0 3px #fff, 0 4px 14px rgba(0,0,0,.18)` : undefined,
      background: C.accentSoft || "#fff0ee",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      position: "relative"
    }}>
      <Img
        src={SURFACE.previewCharacterUrl || staticFile(sprite)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: zoomFace ? "cover" : "contain",
          ...(zoomFace ? { objectPosition: "50% 0%", transform: "translate(2.5%, 4%) scale(1.42)", transformOrigin: "50% 0%" } : {}),
          display: "block"
        }}
      />
    </div>
  );
};
