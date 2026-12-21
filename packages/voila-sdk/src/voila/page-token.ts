interface PagedResponse {
  readonly metadata?: { readonly nextPageToken?: string | null }
  readonly nextPageToken?: string
}

/**
 * Product pages carry their cursor under `metadata`. The older top-level
 * position is still read, because a missed cursor looks exactly like a last
 * page: the caller is told there is nothing more rather than given an error.
 */
export const responsePageToken = (response: PagedResponse): string | undefined =>
  response.metadata?.nextPageToken ?? response.nextPageToken
