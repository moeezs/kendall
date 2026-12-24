import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

let model: FeatureExtractionPipeline | undefined;

export async function generateEmbedding(text: string): Promise<number[]> {
  model ??= await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
  const output = await model(text, { pooling: "mean", normalize: true });
  return Array.from(output.data as Float32Array);
}
