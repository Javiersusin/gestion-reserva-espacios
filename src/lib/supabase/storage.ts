import { supabase } from "./client";

export async function uploadSpaceImage(spaceId: string, file: File): Promise<string | null> {
  if (!supabase) return null;

  const ext = file.name.split(".").pop() || "jpg";
  const path = `espacios/${spaceId}/${Date.now()}.${ext}`;

  const { error } = await supabase.storage.from("espacios").upload(path, file, {
    cacheControl: "3600",
    upsert: true,
  });

  if (error) {
    console.error("[storage] upload error:", error.message);
    return null;
  }

  const { data: publicUrl } = supabase.storage.from("espacios").getPublicUrl(path);
  return publicUrl.publicUrl;
}

export async function deleteSpaceImage(url: string): Promise<boolean> {
  if (!supabase || !url) return false;

  const bucketUrl = supabase.storage.from("espacios").getPublicUrl("").data.publicUrl;
  if (!url.startsWith(bucketUrl)) return true;

  const path = url.replace(bucketUrl, "");
  const { error } = await supabase.storage.from("espacios").remove([path]);
  return !error;
}
