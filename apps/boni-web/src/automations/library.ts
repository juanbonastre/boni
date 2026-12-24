/**
 * The owner's saved functions as the store keeps them (docs/automatizaciones.md AU-147): asked when an editor opens
 * and after each change, so what the code editor completes and marks, what a draft would be published with and
 * «Funciones» are one list; and his installed packages (AU-145). Null while they are not known: a server before them, or one out of reach.
 */
import { useMemo } from "react";
import { ApiError } from "../core/api.ts";
import { agentApi, useStore } from "../store.ts";
import { automationsClient } from "./client.ts";
import { packagesClient } from "./packages.ts";

const client = automationsClient(agentApi);

/** The list, asked again; what was known stays when it cannot be read. Throws what the server answered. */
export async function readFunctions() {
  const functions = await client.functions();
  useStore.setState({ functions });
  return functions;
}

/** The same for who only marks and completes with it: without it, nothing is marked. */
export const loadFunctions = (): Promise<unknown> => readFunctions().catch(() => null);

/** A server of before them answers that there is no automation of that name. */
export const withoutThem = (e: unknown): boolean => e instanceof ApiError && e.status === 404;

const packages = packagesClient(agentApi);
/** «Paquetes» (AU-145), asked again; the empty canvas offers the templates they brought. Throws what the server answered. */
export async function readPackages() {
  const list = await packages.list();
  useStore.setState({ packages: list.packages });
  return list;
}
export const loadPackages = (): Promise<unknown> => readPackages().catch(() => null);

/** The functions alone, as the core takes them, or null while they are not known. */
export function useLibrary() {
  const functions = useStore((s) => s.functions);
  return useMemo(() => functions?.map((f) => f.fn) ?? null, [functions]);
}
