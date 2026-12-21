import { Result } from "effect"
import { describe, expect, it } from "vitest"

import { parseSearchResponse } from "../../src/voila/catalog-search.js"

const paginationOf = (page: object) =>
  Result.getOrThrow(Result.map(parseSearchResponse({ productGroups: [], ...page }), ({ pagination }) => pagination))

describe("response page tokens", () => {
  it("reads the cursor from page metadata", () => {
    expect(paginationOf({ metadata: { nextPageToken: "cursor" } })).toEqual({ nextPageToken: "cursor" })
  })

  it("still reads a top-level cursor", () => {
    expect(paginationOf({ nextPageToken: "cursor" })).toEqual({ nextPageToken: "cursor" })
  })

  it("reports no cursor on the last page", () => {
    expect(paginationOf({ metadata: {} })).toEqual({})
    expect(paginationOf({ metadata: { nextPageToken: null } })).toEqual({})
  })
})
