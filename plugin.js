// @ts-check
/// <reference path="./kino.d.ts" />
// Kino plugin: Kino Radio -- live radio stations from the open Radio Browser directory (apiVersion 35).
// Read it top to bottom:
//   1. Radio Browser client (servers, failover)   2. texts   3. stations (filters, mapping)   4. storage (safeSet)
//   5. search, home and browse   6. resolve and channels   7. queue (upNext)   8. screen
// Declared hosts: api.radio-browser.info and *.api.radio-browser.info (a wildcard does not cover its own bare domain).
// Skeleton: every export answers empty until its task fills it in.

export async function search() {
  return { items: [] };
}
export async function home() {
  return { rows: [] };
}
export async function browse() {
  throw kino.error("not_found", "nothing to browse yet");
}
export async function episodes() {
  throw kino.error("not_found", "no episodes");
}
export async function resolve() {
  throw kino.error("not_found", "nothing to resolve yet");
}
export async function liveCategories() {
  return [];
}
export async function liveChannels() {
  return { items: [] };
}
export async function liveSearch() {
  return { items: [] };
}
export async function upNext() {
  return { tracks: [] };
}
export async function screenEvent() {
  return null;
}
export async function screen() {
  return { type: "Text", text: "Kino Radio" };
}
