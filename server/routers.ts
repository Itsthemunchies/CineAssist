typescript
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { invokeLLM } from "./_core/llm";
import { generateImage } from "./_core/imageGeneration";
import { storagePut } from "./storage";
import { z } from "zod";
import { TRPCError } from "@trpc/server";

const SYSTEM_PROMPT = `You are a versatile, knowledgeable AI assistant. You can help with any topic — questions, research, brainstorming, writing, coding, advice, analysis, and more. Keep responses conversational and concise.

You also have specialized filmmaker tools built into this app, including a director's viewfinder, light meter, color temperature analyzer, and sun tracker. When the user asks you to do something related to these tools, include a JSON command block at the END of your response (after your conversational reply) in this exact format:

\`\`\`command
{"action": "ACTION_NAME", "params": {...}}
\`\`\`

Available actions:
- setLens: {"action":"setLens","params":{"focalLength":50}} — values: 24,35,50,85,100,135,200
- setSensor: {"action":"setSensor","params":{"sensor":"Super 35"}} — values: "Full Frame","Super 35","ARRI Alexa","RED Dragon","Micro 4/3"
- setAspectRatio: {"action":"setAspectRatio","params":{"ratio":"2.39:1 Anamorphic"}} — values: "2.39:1 Anamorphic","1.85:1 Flat","16:9 HD","4:3 Academy","1:1 Square","1.43:1 IMAX"
- navigateTo: {"action":"navigateTo","params":{"page":"viewfinder"}} — values: "chat","viewfinder","light-meter","sun-tracker","scout"
- takeScreenshot: {"action":"takeScreenshot","params":{}}
- getColorTemp: {"action":"getColorTemp","params":{}}
- getSunInfo: {"action":"getSunInfo","params":{}}

Examples:
- "Show me a 50mm on Super 35" → set lens to 50, sensor to Super 35, navigate to viewfinder
- "Switch to 2.39 aspect ratio" → set aspect ratio
- "What's the color temperature?" → navigate to light meter, get color temp
- "When's golden hour?" → navigate to sun tracker, get sun info
- "Take a screenshot" → take screenshot

You can chain multiple commands by including multiple command blocks. Always give a brief conversational response before the command. Only use commands when the user is asking about the filmmaker tools — for general questions, just respond normally without any command blocks.`;

const LOCATION_ANALYSIS_PROMPT = `You are an expert cinematographer and location scout. Analyze the provided image of a location and suggest 4-5 creative shot ideas that would work well in this space.

For each shot suggestion, provide:
1. A descriptive title for the shot
2. Recommended focal length (choose from: 24mm, 35mm, 50mm, 85mm, 100mm, 135mm, 200mm)
3. Camera angle and height recommendation
4. Composition notes (rule of thirds, leading lines, framing, etc.)
5. Lighting considerations for this shot
6. A detailed image generation prompt that describes exactly what this shot would look like — include the specific location details visible in the photo, the camera angle, focal length characteristics (depth of field, compression), lighting mood, and cinematic style. Make the prompt vivid and specific enough to generate a realistic reference image.

Respond in this exact JSON format:
{
  "locationDescription": "Brief description of the location and its cinematic potential",
  "shots": [
    {
      "title": "Shot title",
      "focalLength": "50mm",
      "angle": "Low angle, camera at knee height",
      "composition": "Rule of thirds with subject at left intersection",
      "lighting": "Backlit with natural window light creating rim lighting",
      "description": "Full description of the shot idea",
      "imagePrompt": "Detailed prompt for generating a reference image of this shot"
    }
  ]
}`;

const messageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string(),
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  ai: router({
    /**
     * AI Chat — requires Manus login. Uses the built-in Forge API key.
     */
    chat: protectedProcedure
      .input(
        z.object({
          messages: z.array(messageSchema),
        })
      )
      .mutation(async ({ input }) => {
        const messages = [
          { role: "system" as const, content: SYSTEM_PROMPT },
          ...input.messages.filter((m) => m.role !== "system"),
        ];

        const result = await invokeLLM({ messages });

        const content =
          typeof result.choices[0]?.message?.content === "string"
            ? result.choices[0].message.content
            : "";

        const commandRegex = /```command\s*\n([\s\S]*?)\n```/g;
        const commands: Array<{ action: string; params: Record<string, any> }> = [];
        let match;
        while ((match = commandRegex.exec(content)) !== null) {
          try {
            commands.push(JSON.parse(match[1].trim()));
          } catch {}
        }

        const displayContent = content
          .replace(/```command\s*\n[\s\S]*?\n```/g, "")
          .trim();

        return {
          content: displayContent,
          commands,
        };
      }),

    /**
     * Location analysis — requires Manus login. Uses the built-in Forge API key.
     */
    analyzeLocation: protectedProcedure
      .input(
        z.object({
          imageUrls: z.array(z.string().url()).min(1).max(10),
        })
      )
      .mutation(async ({ input }) => {
        const contentParts: any[] = [
          {
            type: "text",
            text: `Analyze ${input.imageUrls.length > 1 ? "these " + input.imageUrls.length + " images of the same location from different angles" : "this location"} for cinematic shot ideas. Return your response as JSON only.`,
          },
        ];
        for (const url of input.imageUrls) {
          contentParts.push({
            type: "image_url",
            image_url: { url, detail: "high" },
          });
        }

        const result = await invokeLLM({
          messages: [
            { role: "system", content: LOCATION_ANALYSIS_PROMPT },
            { role: "user", content: contentParts },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "location_analysis",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  locationDescription: {
                    type: "string",
                    description: "Brief description of the location",
                  },
                  shots: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        title: { type: "string" },
                        focalLength: { type: "string" },
                        angle: { type: "string" },
                        composition: { type: "string" },
                        lighting: { type: "string" },
                        description: { type: "string" },
                        imagePrompt: { type: "string" },
                      },
                      required: [
                        "title",
                        "focalLength",
                        "angle",
                        "composition",
                        "lighting",
                        "description",
                        "imagePrompt",
                      ],
                      additionalProperties: false,
                    },
                  },
                },
                required: ["locationDescription", "shots"],
                additionalProperties: false,
              },
            },
          },
        });

        const content =
          typeof result.choices[0]?.message?.content === "string"
            ? result.choices[0].message.content
            : "";

        try {
          return JSON.parse(content) as {
            locationDescription: string;
            shots: Array<{
              title: string;
              focalLength: string;
              angle: string;
              composition: string;
              lighting: string;
              description: string;
              imagePrompt: string;
            }>;
          };
        } catch {
          return {
            locationDescription: "Unable to parse analysis results.",
            shots: [],
          };
        }
      }),

    /**
     * Generate a shot reference image — requires Manus login. Uses the built-in Forge API key.
     */
    generateShotImage: protectedProcedure
      .input(
        z.object({
          prompt: z.string(),
          shotTitle: z.string(),
          focalLength: z.string(),
        })
      )
      .mutation(async ({ input }) => {
        try {
          const enhancedPrompt = `Cinematic film still, ${input.prompt}. Shot on ${input.focalLength} lens. Professional cinematography, high production value, film grain, cinematic color grading.`;
          const { url } = await generateImage({ prompt: enhancedPrompt });
          return {
            success: true,
            imageUrl: url || null,
            error: null,
          };
        } catch (error: any) {
          if (error instanceof TRPCError) throw error;
          return {
            success: false,
            imageUrl: null,
            error: error.message || "Image generation failed",
          };
        }
      }),

    /**
     * Upload a location photo to S3 — public, no login required.
     */
    uploadLocationImage: publicProcedure
      .input(
        z.object({
          base64: z.string(),
          mimeType: z.string().default("image/jpeg"),
        })
      )
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.base64, "base64");
        const ext = input.mimeType.includes("png") ? "png" : "jpg";
        const key = `location-scout/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const { url } = await storagePut(key, buffer, input.mimeType);
        return { url };
      }),
  }),
});

export type AppRouter = typeof appRouter;