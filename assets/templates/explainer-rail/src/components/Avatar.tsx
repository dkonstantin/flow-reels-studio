import React from "react";
import { Img, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, SURFACE } from "../theme";
import envelopeData from "../mouth_envelope.json";
import tl from "../timeline.json";

/**
 * Alexeev Avatar: Perfectly centered 2D character portrait with real-time audio-synced lipsync.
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
  if (!SURFACE.characterEnabled) return null;
  const data = tl as typeof tl & { character_schedule?: [number, string][]; calibrated_poses?: string[] };
  const track = envelopeData as typeof envelopeData & { shapes?: string[] };
  const schedule = data.character_schedule || [];
  let pose = "1";
  for (const [start, id] of schedule) {
    if (frame / fps >= start) pose = id;
  }
  const ov = platform !== "instagram" ? (tl as any).platform_cta?.[platform] : null;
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
