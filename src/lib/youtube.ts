import type { FetchFn } from "./types";
import { httpFetch } from "./httpFetch";

export const YOUTUBE_READONLY_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

export interface YouTubeVideo {
  id: string;
  title: string;
  description: string;
  publishedAt?: string;
  thumbnailUrl?: string;
  watchUrl: string;
}

export interface YouTubeUploadsPage {
  playlistId: string;
  videos: YouTubeVideo[];
  nextPageToken?: string;
  totalResults?: number;
}

function messageFromError(data: unknown, fallback: string): string {
  const root = data && typeof data === "object" ? data as Record<string, unknown> : {};
  const error = root.error && typeof root.error === "object" ? root.error as Record<string, unknown> : {};
  return typeof error.message === "string" && error.message ? error.message : fallback;
}

async function apiGet(fetchFn: FetchFn, url: URL, accessToken: string): Promise<Record<string, unknown>> {
  const response = await fetchFn(url.toString(), {
    headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}` },
  });
  let body: unknown;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    throw new Error(messageFromError(body, `YouTube API returned HTTP ${response.status}.`));
  }
  if (!body || typeof body !== "object") throw new Error("YouTube returned an unreadable response.");
  return body as Record<string, unknown>;
}

/** Find the authenticated channel's own uploads playlist (read-only scope). */
export async function getUploadsPlaylistId(
  accessToken: string,
  fetchFn: FetchFn = httpFetch,
): Promise<string> {
  const url = new URL("https://youtube.googleapis.com/youtube/v3/channels");
  url.search = new URLSearchParams({ part: "contentDetails", mine: "true" }).toString();
  const body = await apiGet(fetchFn, url, accessToken);
  const items = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
  const details = items[0]?.contentDetails as Record<string, unknown> | undefined;
  const related = details?.relatedPlaylists as Record<string, unknown> | undefined;
  const playlistId = related?.uploads;
  if (typeof playlistId !== "string" || !playlistId) {
    throw new Error("No YouTube channel uploads playlist was returned for this Google account.");
  }
  return playlistId;
}

/** Read one page (up to 50 videos) from the user's uploads playlist. */
export async function listUploadsPage(
  accessToken: string,
  playlistId?: string,
  pageToken?: string,
  fetchFn: FetchFn = httpFetch,
): Promise<YouTubeUploadsPage> {
  const resolvedPlaylistId = playlistId || await getUploadsPlaylistId(accessToken, fetchFn);
  const url = new URL("https://youtube.googleapis.com/youtube/v3/playlistItems");
  const params = new URLSearchParams({ part: "snippet,contentDetails", playlistId: resolvedPlaylistId, maxResults: "50" });
  if (pageToken) params.set("pageToken", pageToken);
  url.search = params.toString();
  const body = await apiGet(fetchFn, url, accessToken);
  const rawItems = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
  const videos = rawItems.flatMap((item) => {
    const snippet = item.snippet && typeof item.snippet === "object" ? item.snippet as Record<string, unknown> : {};
    const resource = snippet.resourceId && typeof snippet.resourceId === "object" ? snippet.resourceId as Record<string, unknown> : {};
    const id = resource.videoId;
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(id)) return [];
    const thumbnails = snippet.thumbnails && typeof snippet.thumbnails === "object" ? snippet.thumbnails as Record<string, unknown> : {};
    const thumbnail = (thumbnails.high ?? thumbnails.medium ?? thumbnails.default) as Record<string, unknown> | undefined;
    return [{
      id,
      title: typeof snippet.title === "string" ? snippet.title : "Untitled video",
      description: typeof snippet.description === "string" ? snippet.description : "",
      publishedAt: typeof snippet.publishedAt === "string" ? snippet.publishedAt : undefined,
      thumbnailUrl: typeof thumbnail?.url === "string" ? thumbnail.url : undefined,
      watchUrl: `https://www.youtube.com/watch?v=${id}`,
    }];
  });
  const pageInfo = body.pageInfo && typeof body.pageInfo === "object" ? body.pageInfo as Record<string, unknown> : {};
  return {
    playlistId: resolvedPlaylistId,
    videos,
    nextPageToken: typeof body.nextPageToken === "string" ? body.nextPageToken : undefined,
    totalResults: typeof pageInfo.totalResults === "number" ? pageInfo.totalResults : undefined,
  };
}

function escapeAttribute(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** WordPress Custom HTML embed for a validated YouTube video ID. */
export function buildYouTubeEmbed(video: Pick<YouTubeVideo, "id" | "title">): string {
  if (!/^[A-Za-z0-9_-]{11}$/.test(video.id)) throw new Error("Invalid YouTube video ID.");
  const title = escapeAttribute(video.title || "YouTube video");
  return `<iframe title="${title}" width="560" height="315" src="https://www.youtube-nocookie.com/embed/${video.id}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
}
