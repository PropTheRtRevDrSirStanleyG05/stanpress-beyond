import { describe, expect, it, vi } from "vitest";
import { buildYouTubeEmbed, getUploadsPlaylistId, listUploadsPage } from "../youtube";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

describe("YouTube uploads library", () => {
  it("finds the signed-in channel uploads playlist and fetches a paginated page", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(response({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UU123" } } }] }))
      .mockResolvedValueOnce(response({
        nextPageToken: "next-2",
        pageInfo: { totalResults: 71 },
        items: [
          { snippet: { title: "My video", description: "desc", publishedAt: "2026-01-01T00:00:00Z", resourceId: { videoId: "abcdefghijk" }, thumbnails: { high: { url: "https://i.ytimg.com/thumb.jpg" } } } },
          { snippet: { title: "Malformed", resourceId: { videoId: "not-valid" } } },
        ],
      }));
    const page = await listUploadsPage("access", undefined, undefined, fetchFn);
    expect(page).toMatchObject({
      playlistId: "UU123",
      nextPageToken: "next-2",
      totalResults: 71,
      videos: [{ id: "abcdefghijk", title: "My video", watchUrl: "https://www.youtube.com/watch?v=abcdefghijk", thumbnailUrl: "https://i.ytimg.com/thumb.jpg" }],
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain("mine=true");
    expect(String(fetchFn.mock.calls[1]?.[0])).toContain("maxResults=50");
    expect((fetchFn.mock.calls[1]?.[1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer access" });
  });

  it("uses the provided playlist and page token without re-querying channels", async () => {
    const fetchFn = vi.fn().mockResolvedValue(response({ items: [] }));
    const page = await listUploadsPage("access", "UU123", "next%2Ftoken", fetchFn);
    expect(page.playlistId).toBe("UU123");
    expect(String(fetchFn.mock.calls[0]?.[0])).toContain("pageToken=next%252Ftoken");
  });

  it("reports Google API errors clearly", async () => {
    await expect(getUploadsPlaylistId("bad", vi.fn().mockResolvedValue(
      response({ error: { message: "Invalid Credentials" } }, 401),
    ))).rejects.toThrow("Invalid Credentials");
  });

  it("builds a privacy-friendly embed and escapes the title", () => {
    const embed = buildYouTubeEmbed({ id: "abcdefghijk", title: 'Stanley "& <Beyond>' });
    expect(embed).toContain('src="https://www.youtube-nocookie.com/embed/abcdefghijk"');
    expect(embed).toContain('title="Stanley &quot;&amp; &lt;Beyond&gt;"');
    expect(embed).toContain("loading=\"lazy\"");
    expect(() => buildYouTubeEmbed({ id: "bad/id", title: "x" })).toThrow("Invalid YouTube video ID");
  });
});
