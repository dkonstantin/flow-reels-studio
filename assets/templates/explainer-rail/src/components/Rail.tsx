import React from "react";
import { C, SANS, BEBAS, RAIL_X, HEAD_Y, SECTION, H, SURFACE } from "../theme";
import { Avatar } from "./Avatar";
import { MBlur } from "../lib";
import tl from "../timeline.json";

/**
 * Left progress rail. Chapters sit SECTION px apart on an endless vertical track.
 * `scroll` moves the track up; the active node always lands on HEAD_Y where the avatar sits.
 */
export const Rail: React.FC<{
  labels: string[];
  scroll: number;
  speed: number;
  opacity: number;
  talking: boolean;
  platform?: "instagram" | "youtube" | "tiktok" | "other" | "clean";
}> = ({ labels, scroll, speed, opacity, talking, platform = "instagram" }) => {
  const active = Math.round(scroll);
  const hasRealSpeaker = Boolean((tl as any).speaker_video?.enabled || SURFACE.previewSpeakerVideo?.enabled);
  const hasSpeaker = SURFACE.characterEnabled || hasRealSpeaker;
  return (
    <div style={{ position: "absolute", inset: 0, opacity }}>
      {/* Background track line */}
      <div style={{ position: "absolute", left: RAIL_X - 2, top: 0, width: 4, height: H, background: "#DAD6CD", borderRadius: 2 }} />
      {/* Progress track line above avatar */}
      <div style={{ position: "absolute", left: RAIL_X - 2, top: 0, width: 4, height: HEAD_Y, background: SURFACE.accentFill, borderRadius: 2 }} />
      <MBlur y={Math.min(18, speed * 16)} style={{ position: "absolute", inset: 0 }}>
        {labels.map((label, i) => {
          const y = HEAD_Y + (i - scroll) * SECTION;
          if (y < -100 || y > H + 100) return null;
          const isActive = i === active;
          const num = String(i + 1).padStart(2, "0");
          return (
            <div key={i} style={{ position: "absolute", left: RAIL_X, top: y, transform: "translate(-50%, -50%)" }}>
              {i <= active
                ? <div style={{ width: 16, height: 16, borderRadius: 8, background: C.accent, border: "3px solid #fff", boxShadow: "0 0 0 2.5px " + C.accent }} />
                : <div style={{ width: 18, height: 18, borderRadius: 9, background: "#fff", border: "2.5px solid #C9C6BE" }} />}
              <div data-wiz-target="rail" data-rail-idx={i} style={{
                position: "absolute",
                left: isActive && hasSpeaker ? (hasRealSpeaker ? 60 : 58) : 28,
                top: "50%",
                transform: "translateY(-50%)",
                display: "flex",
                alignItems: "center",
                gap: 9,
                padding: "7px 16px 7px 9px",
                borderRadius: 999,
                fontFamily: SANS,
                fontSize: 16,
                fontWeight: 700,
                whiteSpace: "nowrap",
                background: isActive ? SURFACE.accentFill : "#fff",
                color: isActive ? "#fff" : C.ink,
                border: isActive ? "none" : "1.5px solid #DAD6CD",
                boxShadow: isActive ? `0 6px 18px ${C.accentGlow}` : "0 2px 6px rgba(0,0,0,.06)"
              }}>
                <span style={{
                  fontFamily: BEBAS,
                  fontSize: 19,
                  letterSpacing: 1,
                  padding: "2px 7px",
                  borderRadius: 6,
                  background: isActive ? "rgba(255,255,255,.24)" : "#EAE7E0",
                  color: isActive ? "#fff" : C.muted
                }}>
                  {num}
                </span>
                {label}
              </div>
            </div>
          );
        })}
      </MBlur>
      {/* avatar = progress head */}
      {hasSpeaker && (
        <div style={{ position: "absolute", left: RAIL_X, top: HEAD_Y, transform: `translate(-50%, -50%) scale(${1 - Math.min(0.15, speed * 0.2)})` }}>
          <Avatar size={hasRealSpeaker ? 92 : 86} talking={talking} zoomFace platform={platform} />
        </div>
      )}
    </div>
  );
};
