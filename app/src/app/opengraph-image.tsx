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
          background: "#f7f8fa",
          color: "#294fdb",
          padding: 64,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: 560 }}>
          <div style={{ fontSize: 44, fontWeight: 700 }}>Cuota</div>
          <div style={{ fontSize: 58, lineHeight: 1.1, marginTop: 36 }}>
            All together. All accounted for.
          </div>
          <div
            style={{
              fontSize: 26,
              marginTop: 28,
              color: "#65708a",
              fontFamily: "sans-serif",
            }}
          >
            Pool USDC toward one named bill. Paid to the beneficiary, or
            contributors refund via the keeper.
          </div>
        </div>
        <div
          style={{
            marginLeft: 56,
            flex: 1,
            background: "#ffffff",
            border: "2px solid #dce3f3",
            borderRadius: 24,
            padding: 36,
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div style={{ fontSize: 30 }}>Mama&apos;s hospital bill</div>
          <div style={{ fontSize: 76, fontWeight: 700, marginTop: 18 }}>
            415
          </div>
          <div
            style={{ fontSize: 24, color: "#65708a", fontFamily: "sans-serif" }}
          >
            of 600 USDC collected
          </div>
          <div
            style={{
              height: 18,
              border: "2px solid #294fdb",
              borderRadius: 999,
              marginTop: 24,
              display: "flex",
            }}
          >
            <div
              style={{ width: "69%", background: "#294fdb", borderRadius: 999 }}
            />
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
