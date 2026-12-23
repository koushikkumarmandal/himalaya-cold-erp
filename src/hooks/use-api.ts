"use client";

import useSWR, { mutate as globalMutate, type SWRConfiguration } from "swr";
import { fetcher } from "@/lib/api";

export function useApi<T>(url: string | null, config?: SWRConfiguration<T>) {
  return useSWR<T>(url, fetcher, {
    revalidateOnFocus: false,
    keepPreviousData: true,
    ...config,
  });
}

/** Revalidate every cached API key that starts with one of the given prefixes. */
export async function refreshApi(...prefixes: string[]) {
  await globalMutate(
    (key) => typeof key === "string" && prefixes.some((p) => key.startsWith(p)),
    undefined,
    { revalidate: true },
  );
}
