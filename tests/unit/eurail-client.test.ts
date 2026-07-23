import { afterEach, describe, expect, it, vi } from "vitest";
import { findTrips, searchStations } from "../../src/eurail-client.js";
import { loadFixture, okJson } from "../helpers.js";

const locations = loadFixture("locations.json");
const journeys = loadFixture("timetable-tgv.json");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function lastFetchUrl(fetchMock: ReturnType<typeof vi.fn>): URL {
  return new URL(String(fetchMock.mock.calls[0][0]));
}

describe("searchStations", () => {
  it("builds the locations URL with an encoded query and timetable headers", async () => {
    const fetchMock = vi.fn(async (_input: any, _init?: any) => okJson(locations));
    vi.stubGlobal("fetch", fetchMock);

    await searchStations("Paris Est");

    const url = lastFetchUrl(fetchMock);
    expect(url.origin + url.pathname).toBe("https://api.timetable.eurail.com/v2/locations");
    expect(url.searchParams.get("input")).toBe("Paris Est");

    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Origin).toBe("https://www.interrail.com");
    expect(headers.Accept).toBe("application/json");
  });

  it("maps raw locations to EurailStation objects", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson(locations)));
    const stations = await searchStations("Paris");

    expect(stations).toHaveLength(3);
    expect(stations[0]).toEqual({
      id: "8758600",
      name: "Paris Gare de l'Est",
      lat: 48.8774,
      lng: 2.3595,
      trainStation: true,
      city: false,
    });
    expect(stations[1].city).toBe(true);
    expect(stations[1].trainStation).toBe(false);
  });

  it("respects the limit", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson(locations)));
    expect(await searchStations("Paris", 2)).toHaveLength(2);
  });

  it("returns [] for non-array responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ resultCode: 200 })));
    expect(await searchStations("Paris")).toEqual([]);
  });

  it("throws the API's resultMessage for resultCode >= 400", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => okJson({ resultCode: 500, resultMessage: "Boom" }))
    );
    await expect(searchStations("Paris")).rejects.toThrow("Boom");
  });

  it("throws the HTTP status when there is no resultMessage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({}, 503)));
    await expect(searchStations("Paris")).rejects.toThrow("Eurail API returned 503");
  });

  it("converts aborts into a friendly timeout error", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_input: any, opts: any) =>
        new Promise((_resolve, reject) => {
          opts.signal.addEventListener("abort", () => {
            const err = new Error("The operation was aborted");
            err.name = "AbortError";
            reject(err);
          });
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    const promise = searchStations("Paris");
    const assertion = expect(promise).rejects.toThrow(
      "Interrail timetable request timed out after 30s"
    );
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
  });
});

describe("findTrips", () => {
  it("builds the timetable URL with defaults", async () => {
    const fetchMock = vi.fn(async () => okJson(journeys));
    vi.stubGlobal("fetch", fetchMock);

    const when = new Date("2026-07-15T08:00:00.000Z");
    const result = await findTrips("8758600", "8000098", { when });

    expect(result).toHaveLength(1);
    const url = lastFetchUrl(fetchMock);
    expect(url.pathname).toBe("/v2/timetable");
    expect(url.searchParams.get("origin")).toBe("8758600");
    expect(url.searchParams.get("destination")).toBe("8000098");
    expect(url.searchParams.get("tripsNumber")).toBe("3");
    expect(url.searchParams.get("currency")).toBe("EUR");
    expect(url.searchParams.get("lang")).toBe("en");
    expect(url.searchParams.get("timestamp")).toBe(when.toISOString());
  });

  it("caps tripsNumber at 6", async () => {
    const fetchMock = vi.fn(async () => okJson(journeys));
    vi.stubGlobal("fetch", fetchMock);

    await findTrips("1", "2", { results: 10 });
    expect(lastFetchUrl(fetchMock).searchParams.get("tripsNumber")).toBe("6");
  });

  it("returns [] for non-array responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okJson({ resultCode: 200, resultMessage: "ok" })));
    expect(await findTrips("1", "2")).toEqual([]);
  });
});
