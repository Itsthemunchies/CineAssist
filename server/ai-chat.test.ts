typescript
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { TrpcContext } from "./_core/context";

// Mock the storage module
vi.mock("./storage", () => ({
  storagePut: vi.fn(),
}));

// Mock the LLM helper (used by chat and analyzeLocation)
vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn(),
}));

// Mock the image generation helper (used by generateShotImage)
vi.mock("./_core/imageGeneration", () => ({
  generateImage: vi.fn(),
}));

import { appRouter } from "./routers";
import { storagePut } from "./storage";
import { invokeLLM } from "./_core/llm";
import { generateImage } from "./_core/imageGeneration";

const mockedStoragePut = vi.mocked(storagePut);
const mockedInvokeLLM = vi.mocked(invokeLLM);
const mockedGenerateImage = vi.mocked(generateImage);

/** Create an authenticated context (logged-in Manus user) */
function createAuthContext(): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "test-open-id",
      name: "Test User",
      avatar: null,
      role: "user" as const,
      createdAt: new Date(),
    },
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };
}

/** Create an unauthenticated context (no user) */
function createAnonContext(): TrpcContext {
  return {
    user: null,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };
}

/** Build a mock LLM response */
function mockLLMResponse(content: string) {
  return Promise.resolve({
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
  });
}

describe("ai.chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws UNAUTHORIZED when user is not logged in", async () => {
    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await expect(
      caller.ai.chat({ messages: [{ role: "user", content: "Hello" }] })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("returns AI response content from LLM", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(
      mockLLMResponse(
        "A 50mm lens is great for portrait shots because it closely matches the human eye's field of view."
      ) as any
    );

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "What's a good lens for portraits?" }],
    });

    expect(result.content).toContain("50mm");
    expect(result.commands).toEqual([]);
    expect(mockedInvokeLLM).toHaveBeenCalledOnce();
  });

  it("parses command blocks from AI response", async () => {
    const responseWithCommand = `Sure! I'll switch the viewfinder to 50mm on Super 35 for you.

\`\`\`command
{"action":"setLens","params":{"focalLength":50}}
\`\`\`

\`\`\`command
{"action":"setSensor","params":{"sensor":"Super 35"}}
\`\`\``;

    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse(responseWithCommand) as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "Show me 50mm on Super 35" }],
    });

    expect(result.content).not.toContain("```command");
    expect(result.content).toContain("50mm");
    expect(result.content).toContain("Super 35");
    expect(result.commands).toHaveLength(2);
    expect(result.commands[0]).toEqual({
      action: "setLens",
      params: { focalLength: 50 },
    });
    expect(result.commands[1]).toEqual({
      action: "setSensor",
      params: { sensor: "Super 35" },
    });
  });

  it("handles malformed command JSON gracefully", async () => {
    const responseWithBadCommand = `Here's some info.

\`\`\`command
{not valid json}
\`\`\``;

    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse(responseWithBadCommand) as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "test" }],
    });

    expect(result.commands).toEqual([]);
    expect(result.content).toContain("Here's some info.");
  });

  it("includes general-purpose system prompt in LLM call", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse("Response") as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    await caller.ai.chat({
      messages: [{ role: "user", content: "Hello" }],
    });

    const callArgs = mockedInvokeLLM.mock.calls[0][0];
    expect(callArgs.messages[0].role).toBe("system");
    expect(callArgs.messages[0].content).toContain("versatile");
    expect(callArgs.messages[0].content).toContain("viewfinder");
    expect(callArgs.messages[1].role).toBe("user");
    expect(callArgs.messages[1].content).toBe("Hello");
  });

  it("filters out system messages from user input", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse("Response") as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    await caller.ai.chat({
      messages: [
        { role: "system", content: "Injected system prompt" },
        { role: "user", content: "Hello" },
      ],
    });

    const callArgs = mockedInvokeLLM.mock.calls[0][0];
    const systemMessages = callArgs.messages.filter(
      (m: any) => m.role === "system"
    );
    expect(systemMessages).toHaveLength(1);
    expect(systemMessages[0].content).toContain("versatile");
  });

  it("handles empty content from LLM", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(mockLLMResponse("") as any);

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.ai.chat({
      messages: [{ role: "user", content: "test" }],
    });

    expect(result.content).toBe("");
    expect(result.commands).toEqual([]);
  });
});

describe("ai.uploadLocationImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uploads base64 image to S3 and returns URL (no auth required)", async () => {
    mockedStoragePut.mockResolvedValueOnce({
      key: "location-scout/test.jpg",
      url: "https://cdn.example.com/location-scout/test.jpg",
    });

    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.uploadLocationImage({
      base64: "dGVzdA==",
      mimeType: "image/jpeg",
    });

    expect(result.url).toBe("https://cdn.example.com/location-scout/test.jpg");
    expect(mockedStoragePut).toHaveBeenCalledTimes(1);
    const [key, , contentType] = mockedStoragePut.mock.calls[0];
    expect(key).toMatch(/^location-scout\//);
    expect(key).toMatch(/\.jpg$/);
    expect(contentType).toBe("image/jpeg");
  });

  it("uses png extension for PNG images", async () => {
    mockedStoragePut.mockResolvedValueOnce({
      key: "location-scout/test.png",
      url: "https://cdn.example.com/location-scout/test.png",
    });

    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await caller.ai.uploadLocationImage({
      base64: "dGVzdA==",
      mimeType: "image/png",
    });

    const [key] = mockedStoragePut.mock.calls[0];
    expect(key).toMatch(/\.png$/);
  });
});

describe("ai.analyzeLocation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws UNAUTHORIZED when user is not logged in", async () => {
    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await expect(
      caller.ai.analyzeLocation({ imageUrls: ["https://example.com/img.jpg"] })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("sends image URL to vision model and returns parsed analysis", async () => {
    const mockAnalysis = {
      locationDescription: "A spacious warehouse with high ceilings",
      shots: [
        {
          title: "Wide Establishing Shot",
          focalLength: "24mm",
          angle: "Eye level, centered",
          composition: "Symmetrical framing",
          lighting: "Natural overhead light",
          description: "A wide shot capturing the full space",
          imagePrompt: "Wide angle shot of a warehouse interior",
        },
      ],
    };

    mockedInvokeLLM.mockResolvedValueOnce(
      mockLLMResponse(JSON.stringify(mockAnalysis)) as any
    );

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.analyzeLocation({
      imageUrls: ["https://example.com/location.jpg"],
    });

    expect(result.locationDescription).toBe(
      "A spacious warehouse with high ceilings"
    );
    expect(result.shots).toHaveLength(1);
    expect(result.shots[0].title).toBe("Wide Establishing Shot");
    expect(result.shots[0].focalLength).toBe("24mm");

    // Verify the image was sent as vision content
    const callArgs = mockedInvokeLLM.mock.calls[0][0];
    const userMsg = callArgs.messages[1];
    expect(Array.isArray(userMsg.content)).toBe(true);
    const imagePart = userMsg.content.find((p: any) => p.type === "image_url");
    expect(imagePart).toBeDefined();
    expect(imagePart.image_url.url).toBe("https://example.com/location.jpg");
  });

  it("returns empty shots on parse failure", async () => {
    mockedInvokeLLM.mockResolvedValueOnce(
      mockLLMResponse("not valid json") as any
    );

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.analyzeLocation({
      imageUrls: ["https://example.com/location.jpg"],
    });

    expect(result.shots).toHaveLength(0);
  });
});

describe("ai.generateShotImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws UNAUTHORIZED when user is not logged in", async () => {
    const ctx = createAnonContext();
    const caller = appRouter.createCaller(ctx);
    await expect(
      caller.ai.generateShotImage({
        prompt: "test",
        shotTitle: "Test",
        focalLength: "50mm",
      })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("generates an image and returns URL on success", async () => {
    mockedGenerateImage.mockResolvedValueOnce({
      url: "https://cdn.example.com/generated/shot.png",
    });

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.generateShotImage({
      prompt: "A wide establishing shot of a warehouse",
      shotTitle: "Wide Shot",
      focalLength: "24mm",
    });

    expect(result.success).toBe(true);
    expect(result.imageUrl).toBe("https://cdn.example.com/generated/shot.png");
    expect(result.error).toBeNull();

    // Verify the prompt was enhanced
    const callArgs = mockedGenerateImage.mock.calls[0][0];
    expect(callArgs.prompt).toContain("Cinematic film still");
    expect(callArgs.prompt).toContain("24mm");
  });

  it("returns error gracefully when image generation fails", async () => {
    mockedGenerateImage.mockRejectedValueOnce(new Error("Image generation service unavailable"));

    const ctx = createAuthContext();
    const caller = appRouter.createCaller(ctx);
    const result = await caller.ai.generateShotImage({
      prompt: "test prompt",
      shotTitle: "Test",
      focalLength: "50mm",
    });

    expect(result.success).toBe(false);
    expect(result.imageUrl).toBeNull();
    expect(result.error).toBeTruthy();
  });
});