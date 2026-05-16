import { beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  process.env.VITE_APP_ID = "cineassist-app";
  process.env.JWT_SECRET = "test-secret";
});

describe("sdk.verifySession", () => {
  it("accepts sessions when the OAuth profile name is blank", async () => {
    const { sdk } = await import("./_core/sdk");

    const token = await sdk.createSessionToken("open-id-123", {
      name: "",
      expiresInMs: 60_000,
    });

    await expect(sdk.verifySession(token)).resolves.toEqual({
      openId: "open-id-123",
      appId: "cineassist-app",
      name: "",
    });
  });
});
