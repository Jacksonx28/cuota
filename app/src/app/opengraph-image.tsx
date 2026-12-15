import { ImageResponse } from "next/og";

export const alt = "Cuota: everyone pays their share, nobody holds the money";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "#faf4e8",
          color: "#2b1830",
          padding: 64,
          fontFamily: "Georgia, serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: 560 }}>
          <div style={{ fontSize: 44, fontWeight: 700 }}>Cuota</div>
          <div style={{ fontSize: 58, lineHeight: 1.1, marginTop: 36 }}>
            Everyone pays their share. Nobody holds the money.
          </div>
          <div
            style={{
              fontSize: 26,
              marginTop: 28,
              color: "#5c4356",
              fontFamily: "sans-serif",
            }}
          >
            Pool USDC toward one named bill. Paid to the beneficiary, or
            refunded to everyone.
          </div>
        </div>
        <div
          style={{
            marginLeft: 56,
            flex: 1,
            background: "#fffdf7",
            border: "2px solid #c9b48c",
            borderRadius: 10,
            padding: 36,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div style={{ fontSize: 30 }}>Mama&apos;s hospital bill</div>
          <div style={{ fontSize: 76, fontWeight: 700, marginTop: 18 }}>415</div>
          <div style={{ fontSize: 24, color: "#5c4356", fontFamily: "sans-serif" }}>
            of 600 USDC collected
          </div>
          <div
            style={{
              height: 18,
              border: "2px solid #2b1830",
              borderRadius: 999,
              marginTop: 24,
              display: "flex",
            }}
          >
            <div style={{ width: "69%", background: "#e9a13b", borderRadius: 999 }} />
          </div>
          <div
            style={{
              marginTop: 30,
              fontSize: 24,
              fontFamily: "sans-serif",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span>Adaeze</span>
            <span>120</span>
          </div>
          <div
            style={{
              marginTop: 12,
              fontSize: 24,
              fontFamily: "sans-serif",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span>Tunde</span>
            <span>80</span>
          </div>
          <div
            style={{
              marginTop: 12,
              fontSize: 24,
              fontFamily: "sans-serif",
              color: "#8a5a00",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span>Match unlocked</span>
            <span>+150</span>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
