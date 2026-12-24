export function fileIcon(filename: string): string {
  if (filename.endsWith(".pdf")) return "description";
  if (/\.(png|jpg|jpeg)$/i.test(filename)) return "image";
  return "article";
}
