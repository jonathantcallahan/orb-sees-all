import { describe, expect, it } from "vitest";
import { redact } from "./redact";

describe("saved errors", () => {
  it("keep no tokens or keys", () => {
    const text = "auth failed for xoxb-1234567890-abcdefghij with ATATT3xFfGF0abcdefghijklmnopqrstuv and ghp_abcdefghijklmnopqrstuvwxyz123456";
    expect(redact(text)).toBe("auth failed for [redacted] with [redacted] and [redacted]");
  });

  it("keep no bearer headers or secrets in addresses", () => {
    expect(redact("Authorization: Bearer abc.def.ghijklmnop")).toBe("Authorization: [redacted]");
    expect(redact("GET https://x.example.com/a?id=1&token=s3cr3t&b=2")).toBe("GET https://x.example.com/a?id=1&token=[redacted]&b=2");
  });

  it("don't name the user's home folder", () => {
    expect(redact("ENOENT: /Users/sam/Library/x.db", "/Users/sam")).toBe("ENOENT: ~/Library/x.db");
    expect(redact("spawn C:\\Users\\Sam\\bin\\claude.exe")).toBe("spawn ~\\bin\\claude.exe");
  });

  it("are cut to a length worth keeping", () => {
    expect(redact("x".repeat(5000))).toHaveLength(2000);
  });

  it("leave ordinary errors as they are", () => {
    expect(redact("Slack wasn't reachable: the connector needs authorization")).toBe("Slack wasn't reachable: the connector needs authorization");
  });
});
