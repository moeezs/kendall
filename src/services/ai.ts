import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

let model: Promise<FeatureExtractionPipeline> | undefined;

export async function generateEmbedding(text: string): Promise<number[]> {
  model ??= pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2").catch((err) => {
    model = undefined;
    throw err;
  });
  const output = await (await model)(text, { pooling: "mean", normalize: true });
  return Array.from(output.data as Float32Array);
}
