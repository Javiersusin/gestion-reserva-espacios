import { useEffect } from "react";
import { marca } from "@/config";

const BASE = marca;

export function useDocumentTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${BASE}` : BASE;
  }, [title]);
}
