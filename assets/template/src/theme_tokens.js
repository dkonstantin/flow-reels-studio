// AUTO-GENERATED FROM design-system.json BY scripts/sync_design_system.py
(function () {
  window.DESIGN_SYSTEM = {
  "version": "1.0.0",
  "activeTheme": "red",
  "accentGradient": {},
  "stylePreset": "tactile-signature",
  "visualStylePreset": "risograph",
  "defaultTemplate": "tactile",
  "defaultSpeakerMode": "character",
  "previewCharacterUrl": "",
  "previewSpeakerVideo": null,
  "speakerVideoDefaults": {},
  "brand": {
    "name": "ПОТОК КОНТЕНТА",
    "handle": "@your.brand",
    "telegram_bot": "@your_bot",
    "telegram_url": "t.me/your_bot"
  },
  "backgrounds": {
    "paper": {
      "bg": "#f4f2ee",
      "bg2": "#EAE7E0",
      "dot_color": "rgba(0,0,0,0.028)",
      "ink": "#111111",
      "ink2": "#2A2A2A",
      "mute": "#9A978F",
      "faint": "#C9C6BE",
      "line": "#DAD6CD",
      "card": "#FFFFFF",
      "stamp_tone": "accent"
    },
    "dark": {
      "bg": "#0e0e12",
      "dot_color": "rgba(255,255,255,0.03)",
      "ink": "#FFFFFF",
      "highlight": "#FFE600",
      "highlight_dim": "#8A7A00",
      "mute": "#BDBAA8",
      "card": "#1B1B1C",
      "stamp_tone": "yellow"
    },
    "alert": {
      "bg": "#E62A14",
      "dot_color": "rgba(0,0,0,0.045)",
      "ink": "#FFFFFF",
      "highlight": "#FFFFFF",
      "mute": "#FFFFFF",
      "stamp_tone": "yellow"
    }
  },
  "backgroundStyle": {
    "pattern": "grid",
    "pattern_size": 36,
    "grain_opacity": 0.5,
    "vignette_opacity": 0.42,
    "outro_glow_opacity": 0.08,
    "white_glow_center": "50% 44%",
    "white_glow_radius": "68%",
    "dark_white_glow_opacity": 0.28,
    "alert_white_glow_opacity": 0.28,
    "pattern_opacity": 0.1
  },
  "captionStyle": {
    "font_size": 58,
    "keyword_style": "italic_accent",
    "keyword_font": "Bitter",
    "dark_keyword_color": "#FFE600"
  },
  "characterDefaults": {
    "use_placeholder": false,
    "enabled": true
  },
  "palettes": {
    "red": {
      "name": "Фирменный красный",
      "accent": "#fd3820",
      "dark": "#C92A14",
      "soft": "#FFF0EE",
      "glow": "rgba(253, 56, 32, 0.45)",
      "badgeGlow": "rgba(253, 56, 32, 0.6)"
    },
    "orange": {
      "name": "Неоновый оранжевый",
      "accent": "#FF5722",
      "dark": "#D84315",
      "soft": "#FBE9E7",
      "glow": "rgba(255, 87, 34, 0.45)",
      "badgeGlow": "rgba(255, 87, 34, 0.6)"
    },
    "amber": {
      "name": "Теплый янтарный",
      "accent": "#FFB800",
      "dark": "#D48800",
      "soft": "#FFF9E6",
      "glow": "rgba(255, 184, 0, 0.45)",
      "badgeGlow": "rgba(255, 184, 0, 0.6)"
    },
    "green": {
      "name": "Изумрудный зеленый",
      "accent": "#05C46B",
      "dark": "#038B4B",
      "soft": "#E8FBF1",
      "glow": "rgba(5, 196, 107, 0.45)",
      "badgeGlow": "rgba(5, 196, 107, 0.6)"
    },
    "cyan": {
      "name": "Киберпанк циан",
      "accent": "#00C8FF",
      "dark": "#0090B8",
      "soft": "#E5F9FF",
      "glow": "rgba(0, 200, 255, 0.45)",
      "badgeGlow": "rgba(0, 200, 255, 0.6)"
    },
    "blue": {
      "name": "Электрик блю",
      "accent": "#2979FF",
      "dark": "#1565C0",
      "soft": "#EDF4FF",
      "glow": "rgba(41, 121, 255, 0.45)",
      "badgeGlow": "rgba(41, 121, 255, 0.6)"
    },
    "purple": {
      "name": "Фиолетовый ультра",
      "accent": "#8B5CF6",
      "dark": "#6D28D9",
      "soft": "#F5F3FF",
      "glow": "rgba(139, 92, 246, 0.45)",
      "badgeGlow": "rgba(139, 92, 246, 0.6)"
    },
    "pink": {
      "name": "Кислотный розовый",
      "accent": "#FF2E93",
      "dark": "#C2185B",
      "soft": "#FFEBF5",
      "glow": "rgba(255, 46, 147, 0.45)",
      "badgeGlow": "rgba(255, 46, 147, 0.6)"
    }
  },
  "typography": {
    "sans": "Manrope",
    "serif_italic": "Bitter",
    "display": "Bebas Neue Cyrillic",
    "mono": "JetBrains Mono",
    "handwriting": "Caveat",
    "min_font_px": 34,
    "caption_font_px": 58,
    "caption_keyword_px": 70,
    "card_title_min_px": 48,
    "card_title_max_px": 140
  },
  "safeZones": {
    "width": 1080,
    "height": 1920,
    "top_header_y": 198,
    "captions_y": 250,
    "content_top": 554,
    "content_bottom": 1480,
    "right_ui_margin": 105,
    "left_margin": 90,
    "min_gap_px": 50,
    "character_zone_tactile": {
      "x_min": 540,
      "y_min": 1320,
      "x_max": 1080,
      "y_max": 1920
    },
    "lettering_zone_tactile": {
      "x": 74,
      "y": 1495,
      "w": 460,
      "h": 185
    },
    "rail_zone_explainer": {
      "rail_x": 126,
      "stage_left": 222
    }
  },
  "cardDefaults": {
    "full_width": 890,
    "grid_2x2_width": 425,
    "radius": 16,
    "halftone_offset": 18,
    "sticker_card_bg": "#FFFFFF",
    "sticker_card_padding": 6,
    "sticker_card_radius": 16,
    "sticker_card_border": "0px solid #111111",
    "border_width": 0,
    "border_color": "#111111",
    "shadow_style": "halftone",
    "card_surface": "solid",
    "badge_style": "solid",
    "badge_radius": 16,
    "gap": 24,
    "auto_badges": true,
    "auto_highlight": true,
    "hand_lettering": true,
    "shadow_glow_opacity": 0.45
  },
  "bentoGrids": {
    "grid_1_hero": {
      "reff": "4.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 1,
          "aspect": "square"
        }
      ]
    },
    "grid_2_stack": {
      "reff": "3.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        }
      ]
    },
    "grid_2_1": {
      "reff": "8.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        }
      ]
    },
    "grid_1_2": {
      "reff": "6.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        }
      ]
    },
    "grid_2x2": {
      "reff": "5.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        },
        {
          "x": 0.5,
          "y": 0.5,
          "w": 0.5,
          "h": 0.5,
          "aspect": "square"
        }
      ]
    },
    "grid_1_3": {
      "reff": "2.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        }
      ]
    },
    "grid_3_1": {
      "reff": "7.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 1,
          "h": 0.5,
          "aspect": "wide"
        }
      ]
    },
    "grid_6": {
      "reff": "1.jpg",
      "slots": [
        {
          "x": 0,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.3333,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        },
        {
          "x": 0.6667,
          "y": 0.5,
          "w": 0.3333,
          "h": 0.5,
          "aspect": "portrait"
        }
      ]
    }
  },
  "letteringDefaults": {
    "font": "Caveat",
    "size_px": 58,
    "rot_deg": -4.5
  },
  "arrowDefaults": {
    "stroke_width": 5.5,
    "head_length": 18,
    "head_angle_deg": 32,
    "curvature": 0.22,
    "draw_frames": 12,
    "colors": {
      "accent": "{accent}",
      "yellow": "#FFE600",
      "dark": "#111116",
      "white": "#FFFFFF",
      "green": "#05C46B"
    }
  },
  "animationPreferences": {
    "backgrounds": [
      "paper",
      "dark",
      "red"
    ],
    "transition": "animated",
    "arrows": true,
    "stamps": true,
    "icons": true,
    "clicks": true,
    "style": "illustration",
    "media_mode": "gif",
    "style_mix": "mix",
    "allowed": [
      "character",
      "text",
      "diagrams",
      "objects",
      "interfaces",
      "arrows",
      "charts",
      "icons",
      "photo"
    ]
  },
  "motionDynamics": {
    "fps": 30,
    "idle_amp": 3.5,
    "idle_speed": 0.04,
    "min_visual_event_sec": 1,
    "allowed_card_counts": [
      1,
      2,
      3,
      4,
      6
    ],
    "forbid_consecutive_same_layout": true,
    "lead_in_silence_sec": 0.4,
    "target_lufs": -14
  },
  "cta": {
    "profile_mode": "link_input",
    "confetti": true
  }
};
if (typeof document !== "undefined") { const style = document.createElement("style"); style.textContent = "body, #stage, .cap { font-family: \"Grotesk\", sans-serif !important; font-weight: 800; }\n.cap .w.k { font-family: \"BitterIt\" !important; font-weight: 800; font-style: italic; }"; document.head.appendChild(style); }
})();
