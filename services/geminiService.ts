import { GoogleGenAI, Type } from "@google/genai";
import type { FileSystemItem, GeneratedMetadata } from "../lib/types";

const apiKey = import.meta.env.VITE_API_KEY || '';
const ai = new GoogleGenAI({ apiKey });

export const generateSmartMetadata = async (item: FileSystemItem): Promise<GeneratedMetadata> => {
  if (!apiKey) {
    console.warn("No API Key found for Gemini.");
    return { suggestedTags: [], suggestedMetadata: {} };
  }

  const prompt = `
    I have a file named "${item.name}" with content type "${item.contentType || 'unknown'}".
    It was created on ${item.createdAt}.
    
    Please act as a data librarian. Analyze this file information (simulated) and provide:
    1. A short, professional summary of what this file likely contains based on its name and type.
    2. A list of 3-5 relevant tags for organizing this file.
    3. Key-value pairs for metadata (e.g., "department", "documentType", "priority") that might be appropriate.

    Return the result in JSON format.
  `;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
            type: Type.OBJECT,
            properties: {
                summary: { type: Type.STRING },
                suggestedTags: { 
                    type: Type.ARRAY,
                    items: { type: Type.STRING }
                },
                // Schema requires strict properties for objects. 
                // We use an array of key-value pairs to support arbitrary metadata.
                suggestedMetadataEntries: {
                    type: Type.ARRAY,
                    items: {
                        type: Type.OBJECT,
                        properties: {
                            key: { type: Type.STRING },
                            value: { type: Type.STRING }
                        },
                        required: ["key", "value"]
                    }
                }
            }
        }
      }
    });

    const text = response.text;
    if (!text) throw new Error("No response from Gemini");
    
    const parsed = JSON.parse(text);

    // Transform list back to Record<string, string>
    const suggestedMetadata: Record<string, string> = {};
    if (parsed.suggestedMetadataEntries && Array.isArray(parsed.suggestedMetadataEntries)) {
        parsed.suggestedMetadataEntries.forEach((entry: {key: string, value: string}) => {
            if (entry.key && entry.value) {
                suggestedMetadata[entry.key] = entry.value;
            }
        });
    }
    
    return {
        summary: parsed.summary,
        suggestedTags: parsed.suggestedTags || [],
        suggestedMetadata
    };
  } catch (error) {
    console.error("Failed to generate metadata:", error);
    throw error;
  }
};