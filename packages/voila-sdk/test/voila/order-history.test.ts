import { Result } from "effect"
import { describe, expect, it } from "vitest"

import type { SessionSnapshot, VoilaTransportResponse } from "../../src/index.js"
import {
  getCompletedOrders,
  makeSessionSnapshot,
  normalizeCompletedOrdersResponse,
  parseUnknown,
  RawCompletedOrdersGraphqlResponseSchema,
  serializeCookieJar,
  toughCookieJarPort,
  VOILA_BASE_URL
} from "../../src/index.js"
import { respondingTransport, runWith } from "../helpers/transport.js"

const completedOrdersResponse = {
  data: {
    customer: {
      ordersCompleted: {
        edges: [
          {
            node: {
              orderId: "sanitized-order-id-1",
              prices: { total: { amount: "42.50", currency: "CAD" } },
              recurringOrderDefinition: { name: "Weekly staples" },
              region: { regionId: "sanitized-region-id", retailerRegionId: "sanitized-retailer-region-id" },
              delivery: {
                __typename: "HomeDelivery",
                carrier: { carrierId: "sanitized-carrier-id" },
                deliveryMethod: "HOME_DELIVERY",
                destination: { name: "Home" },
                externalLocker: null
              },
              slot: {
                shippingGroupType: "HOME_DELIVERY",
                timeWindow: {
                  end: "2026-06-20T11:00:00-04:00",
                  start: "2026-06-20T10:00:00-04:00",
                  timeZone: "America/Montreal"
                },
                type: "STANDARD"
              },
              status: "DELIVERED"
            }
          },
          {
            node: {
              orderId: "sanitized-order-id-2",
              prices: { total: { amount: "18.20", currency: "CAD" } },
              recurringOrderDefinition: null,
              region: { regionId: "sanitized-region-id", retailerRegionId: "sanitized-retailer-region-id" },
              delivery: {
                __typename: "HomeDelivery",
                deliveryMethod: "HOME_DELIVERY",
                destination: { name: "Imported order address" }
              },
              slot: {
                timeWindow: {
                  end: "2026-05-15T14:00:00-04:00",
                  start: "2026-05-15T13:00:00-04:00",
                  timeZone: "America/Montreal"
                }
              },
              status: "DELIVERED"
            }
          }
        ],
        pageInfo: { endCursor: "sanitized-next-order-cursor", hasNextPage: true },
        retentionPeriod: "ONE_YEAR"
      }
    }
  }
}
const fixtureText = JSON.stringify(completedOrdersResponse)
const csrfToken = "csrf-token"
const sampleMetadata = {
  assetVersion: "asset-version",
  clientRouteId: "client-route-id",
  pageViewId: "page-view-id",
  regionId: "region-id"
}

const makeSession = (token: string = csrfToken): SessionSnapshot => {
  const jar = toughCookieJarPort.create()
  jar.setCookieSync("voila-session=before; Path=/; Secure", VOILA_BASE_URL)

  const cookieJar = serializeCookieJar(jar)

  if (Result.isFailure(cookieJar)) {
    throw new Error("Expected cookie jar serialization to succeed")
  }

  const snapshot = makeSessionSnapshot(sampleMetadata, { token }, cookieJar.success)

  if (Result.isFailure(snapshot)) {
    throw new Error("Expected session snapshot creation to succeed")
  }

  return snapshot.success
}

const makeCompletedOrdersResponse = (body: string = fixtureText, status: number = 200): VoilaTransportResponse => ({
  body,
  headers: { "set-cookie": "fresh-order-cookie=after; Path=/; Secure" },
  status
})

describe("completed order history", () => {
  it("normalizes completed order GraphQL responses", () => {
    const parsed = parseUnknown(RawCompletedOrdersGraphqlResponseSchema, JSON.parse(fixtureText))

    expect(Result.isSuccess(parsed)).toBe(true)

    if (
      Result.isSuccess(parsed) &&
      parsed.success.data !== undefined &&
      parsed.success.data !== null &&
      parsed.success.data.customer !== null &&
      parsed.success.data.customer.ordersCompleted !== null
    ) {
      const result = normalizeCompletedOrdersResponse(parsed.success.data.customer.ordersCompleted)

      expect(Result.isSuccess(result)).toBe(true)

      if (Result.isSuccess(result)) {
        expect(result.success.pagination).toEqual({
          hasNextPage: true,
          nextPageToken: "sanitized-next-order-cursor",
          retentionPeriod: "ONE_YEAR"
        })
        expect(result.success.orders[0]).toMatchObject({
          addressNickName: "Home",
          carrierId: "sanitized-carrier-id",
          deliveryMethod: "HOME_DELIVERY",
          orderId: "sanitized-order-id-1",
          orderTotals: { totalPrice: { amount: "42.50", currency: "CAD" } },
          recurringShoppingDefinition: { name: "Weekly staples" },
          slotType: "STANDARD",
          status: "DELIVERED"
        })
        expect(result.success.orders[1]).toMatchObject({
          addressNickName: "Imported order address",
          deliveryMethod: "HOME_DELIVERY",
          orderId: "sanitized-order-id-2",
          slotType: "STANDARD"
        })
      }
    }
  })

  it("omits absent optional completed order fields", () => {
    const parsed = parseUnknown(RawCompletedOrdersGraphqlResponseSchema, {
      data: {
        customer: {
          ordersCompleted: {
            edges: [
              null,
              { node: null },
              {
                node: {
                  orderId: "sanitized-order-id-3",
                  prices: { total: { amount: "9.99", currency: "CAD" } },
                  region: { regionId: "sanitized-region-id", retailerRegionId: "sanitized-retailer-region-id" },
                  delivery: {
                    __typename: "HomeDelivery",
                    carrier: null,
                    deliveryMethod: "CUSTOMER_COLLECTION",
                    destination: null,
                    externalLocker: { externalLockerId: "sanitized-locker-id" }
                  },
                  slot: {
                    shippingGroupType: null,
                    timeWindow: {
                      end: "2026-04-10T12:00:00-04:00",
                      start: "2026-04-10T11:00:00-04:00",
                      timeZone: "America/Toronto"
                    },
                    type: null
                  },
                  status: "COLLECTED"
                }
              }
            ],
            pageInfo: { endCursor: null, hasNextPage: false }
          }
        }
      }
    })

    expect(Result.isSuccess(parsed)).toBe(true)

    if (
      Result.isSuccess(parsed) &&
      parsed.success.data !== undefined &&
      parsed.success.data !== null &&
      parsed.success.data.customer !== null &&
      parsed.success.data.customer.ordersCompleted !== null
    ) {
      const result = normalizeCompletedOrdersResponse(parsed.success.data.customer.ordersCompleted)

      expect(Result.isSuccess(result)).toBe(true)

      if (Result.isSuccess(result)) {
        expect(result.success.orders).toHaveLength(1)
        expect(result.success.orders[0]).toMatchObject({
          externalAddress: { externalCollectionPointId: "sanitized-locker-id" },
          orderId: "sanitized-order-id-3"
        })
        expect(result.success.orders[0]?.slotType).toBe("STANDARD")
        expect(result.success.orders[0]).not.toHaveProperty("addressNickName")
        expect(result.success.orders[0]).not.toHaveProperty("carrierId")
        expect(result.success.orders[0]).not.toHaveProperty("recurringShoppingDefinition")
        expect(result.success.orders[0]).not.toHaveProperty("shippingGroupType")
        expect(result.success.pagination).toEqual({ hasNextPage: false })
      }
    }
  })

  it("fetches completed orders through the active session and persists cookies", async () => {
    const fake = respondingTransport(makeCompletedOrdersResponse())
    const result = await runWith(getCompletedOrders(makeSession(), { pageSize: 2, pageToken: "previous-cursor" }), fake)

    expect(Result.isSuccess(result)).toBe(true)

    if (Result.isSuccess(result)) {
      const [request] = fake.requests

      expect(request?.method).toBe("POST")
      expect(request?.url.pathname).toBe("/graphql")
      expect(request?.headers["X-CSRF-TOKEN"]).toBe(csrfToken)
      expect(request?.headers.cookie).toContain("voila-session=before")
      expect(JSON.parse(request?.body ?? "{}")).toMatchObject({
        operationName: "GetCompletedOrders",
        variables: { after: "previous-cursor", first: 2 }
      })
      expect(result.success.value.orders).toHaveLength(2)
      expect(result.success.value.pagination.nextPageToken).toBe("sanitized-next-order-cursor")
    }
  })

  it("rejects invalid completed order inputs before network I/O", async () => {
    const fake = respondingTransport(makeCompletedOrdersResponse())
    const result = await runWith(getCompletedOrders(makeSession(), { pageSize: 0 }), fake)

    expect(Result.isFailure(result)).toBe(true)
    expect(fake.requests).toHaveLength(0)

    if (Result.isFailure(result)) {
      expect(result.failure._tag).toBe("CompletedOrdersInputInvalid")
    }
  })

  it("returns typed redacted errors for completed order GraphQL errors", async () => {
    const result = await runWith(
      getCompletedOrders(makeSession(), {}),
      respondingTransport(
        makeCompletedOrdersResponse(JSON.stringify({ errors: [{ message: "secret-account-required-detail" }] }))
      )
    )

    expect(Result.isFailure(result)).toBe(true)
    expect(JSON.stringify(result)).not.toContain("secret-account-required-detail")

    if (Result.isFailure(result)) {
      expect(result.failure._tag).toBe("CompletedOrdersGraphqlError")
    }
  })

  it("returns typed errors when completed orders are unavailable in the GraphQL envelope", async () => {
    for (const body of [
      {},
      { data: null },
      { data: { customer: null } },
      { data: { customer: { ordersCompleted: null } } }
    ]) {
      const result = await runWith(
        getCompletedOrders(makeSession(), {}),
        respondingTransport(makeCompletedOrdersResponse(JSON.stringify(body)))
      )

      expect(Result.isFailure(result)).toBe(true)

      if (Result.isFailure(result)) {
        expect(result.failure._tag).toBe("CompletedOrdersUnavailable")
      }
    }
  })

  it("propagates HTTP client errors as typed recoverable errors", async () => {
    const result = await runWith(
      getCompletedOrders(makeSession(" "), {}),
      respondingTransport(makeCompletedOrdersResponse())
    )

    expect(Result.isFailure(result)).toBe(true)

    if (Result.isFailure(result)) {
      expect(result.failure._tag).toBe("VoilaMissingCsrfToken")
    }
  })
})
