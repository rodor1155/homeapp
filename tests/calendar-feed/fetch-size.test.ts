import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  lookup: vi.fn(),
  responses: [] as {
    statusCode: number;
    headers: Record<string, string | string[] | undefined>;
    chunks: Buffer[];
  }[],
}));

vi.mock("node:dns", () => ({
  promises: {
    lookup: (...args: unknown[]) => h.lookup(...args),
  },
}));

vi.mock("node:https", () => ({
  request: vi.fn(
    (
      _opts: unknown,
      onResponse: (res: EventEmitter & {
        statusCode: number;
        headers: Record<string, string | string[] | undefined>;
        destroy: () => void;
      }) => void
    ) => {
      const req = new EventEmitter() as EventEmitter & {
        end: () => void;
        destroy: () => void;
      };
      req.end = () => {
        const spec = h.responses.shift();
        if (!spec) throw new Error("no mock HTTPS response queued");
        const res = new EventEmitter() as EventEmitter & {
          statusCode: number;
          headers: Record<string, string | string[] | undefined>;
          destroy: () => void;
        };
        res.statusCode = spec.statusCode;
        res.headers = spec.headers;
        res.destroy = () => res.removeAllListeners();
        onResponse(res);
        queueMicrotask(() => {
          for (const chunk of spec.chunks) {
            res.emit("data", chunk);
          }
          res.emit("end");
        });
      };
      req.destroy = () => req.removeAllListeners();
      return req;
    }
  ),
}));

import {
  CalendarError,
  fetchCalendar,
  MAX_CALENDAR_FEED_BYTES,
} from "@/lib/ics";

const FEED_URL = "https://calendar.example.com/public/basic.ics";

const MINIMAL_ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:test@example
DTSTART:20260101
SUMMARY:Test
END:VEVENT
END:VCALENDAR`;

beforeEach(() => {
  h.lookup.mockReset();
  h.responses = [];
  h.lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

describe("fetchCalendar response size", () => {
  it("reads a normal-sized feed", async () => {
    const body = Buffer.from(MINIMAL_ICS);
    h.responses.push({
      statusCode: 200,
      headers: { "content-length": String(body.byteLength) },
      chunks: [body],
    });

    await expect(fetchCalendar(FEED_URL)).resolves.toContain("BEGIN:VCALENDAR");
  });

  it("rejects an oversized Content-Length before parsing", async () => {
    h.responses.push({
      statusCode: 200,
      headers: {
        "content-length": String(MAX_CALENDAR_FEED_BYTES + 1),
      },
      chunks: [Buffer.from(MINIMAL_ICS)],
    });

    const error = await fetchCalendar(FEED_URL).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CalendarError);
    expect(error).toMatchObject({
      message: "That calendar is too big for us to read.",
    });
  });

  it("rejects when a streamed body grows past the cap", async () => {
    const chunk = Buffer.alloc(600_000, "x");
    h.responses.push({
      statusCode: 200,
      headers: {},
      chunks: [chunk, chunk, chunk, chunk],
    });

    const error = await fetchCalendar(FEED_URL).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CalendarError);
    expect(error).toMatchObject({
      message: "That calendar is too big for us to read.",
    });
  });
});