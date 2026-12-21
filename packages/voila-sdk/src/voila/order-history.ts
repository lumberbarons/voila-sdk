import { Effect, Result } from "effect"

import { parseUnknown } from "../domain/parse.js"
import {
  NormalizedCompletedOrdersResultSchema,
  type NormalizedCompletedOrder,
  type NormalizedCompletedOrdersResult,
  type RawCompletedOrderNode,
  type RawCompletedOrdersConnection,
  type RawCompletedOrdersGraphqlResponse,
  RawCompletedOrdersGraphqlResponseSchema,
  type RawCompletedOrderSlot,
  type SessionSnapshot
} from "../domain/schemas/index.js"
import type { VoilaJsonResult, VoilaSdkError } from "./http-client.js"
import { requestVoilaJson } from "./http-client.js"
import type { CompletedOrdersRequestError } from "./order-urls.js"
import { makeCompletedOrdersRequest } from "./order-urls.js"
import type { CookieJarPort } from "./session-snapshot.js"
import type { VoilaTransport } from "./transport.js"

export type CompletedOrdersGraphqlError = { readonly _tag: "CompletedOrdersGraphqlError"; readonly message: string }

export type CompletedOrdersUnavailableError = { readonly _tag: "CompletedOrdersUnavailable"; readonly message: string }

export type CompletedOrdersNormalizationError = {
  readonly _tag: "CompletedOrdersNormalizationError"
  readonly message: string
}

export type GetCompletedOrdersError =
  | CompletedOrdersGraphqlError
  | CompletedOrdersNormalizationError
  | CompletedOrdersRequestError
  | CompletedOrdersUnavailableError
  | VoilaSdkError

export type GetCompletedOrdersResult = VoilaJsonResult<NormalizedCompletedOrdersResult>

const STANDARD_SLOT = "STANDARD"

const isPresent = <A>(value: A | null | undefined): value is A => value !== undefined && value !== null

const projectDelivery = ({
  carrier,
  deliveryMethod,
  destination,
  externalLocker
}: RawCompletedOrderNode["delivery"]) => ({
  ...(isPresent(destination?.name) ? { addressNickName: destination.name } : {}),
  ...(isPresent(carrier) ? { carrierId: carrier.carrierId } : {}),
  deliveryMethod,
  ...(isPresent(externalLocker)
    ? { externalAddress: { externalCollectionPointId: externalLocker.externalLockerId } }
    : {})
})

const projectSlot = ({ shippingGroupType, timeWindow, type }: RawCompletedOrderSlot) => ({
  dates: { deliveryEndDate: timeWindow.end, deliveryStartDate: timeWindow.start, timeZoneId: timeWindow.timeZone },
  ...(isPresent(shippingGroupType) ? { shippingGroupType } : {}),
  slotType: type ?? STANDARD_SLOT
})

const normalizeCompletedOrder = (order: RawCompletedOrderNode): NormalizedCompletedOrder => ({
  ...projectDelivery(order.delivery),
  ...projectSlot(order.slot),
  orderId: order.orderId,
  orderTotals: { totalPrice: order.prices.total },
  ...(isPresent(order.recurringOrderDefinition)
    ? { recurringShoppingDefinition: { name: order.recurringOrderDefinition.name } }
    : {}),
  regionId: order.region.regionId,
  retailerRegionId: order.region.retailerRegionId,
  status: order.status
})

const projectCompletedOrdersResponse = (connection: RawCompletedOrdersConnection) => {
  const orders = connection.edges.flatMap((edge) =>
    edge?.node === undefined || edge.node === null ? [] : [normalizeCompletedOrder(edge.node)]
  )

  return {
    orders,
    pagination: {
      hasNextPage: connection.pageInfo.hasNextPage,
      ...(connection.pageInfo.endCursor === null ? {} : { nextPageToken: connection.pageInfo.endCursor }),
      ...(connection.retentionPeriod === undefined ? {} : { retentionPeriod: connection.retentionPeriod })
    }
  }
}

export const normalizeCompletedOrdersResponse = (
  connection: RawCompletedOrdersConnection
): Result.Result<NormalizedCompletedOrdersResult, CompletedOrdersNormalizationError> =>
  Result.mapError(
    parseUnknown(NormalizedCompletedOrdersResultSchema, projectCompletedOrdersResponse(connection)),
    completedOrdersNormalizationError
  )

const graphqlError = (): CompletedOrdersGraphqlError => ({
  _tag: "CompletedOrdersGraphqlError",
  message: "Voila rejected the completed orders query; Voila's API may have changed, or account login may be required"
})

const completedOrdersUnavailable = (): CompletedOrdersUnavailableError => ({
  _tag: "CompletedOrdersUnavailable",
  message: "Voila completed orders are unavailable for the current session"
})

const completedOrdersNormalizationError = (): CompletedOrdersNormalizationError => ({
  _tag: "CompletedOrdersNormalizationError",
  message: "Voila completed orders could not be normalized"
})

const getCompletedOrdersConnection = (
  response: RawCompletedOrdersGraphqlResponse
): Result.Result<RawCompletedOrdersConnection, CompletedOrdersGraphqlError | CompletedOrdersUnavailableError> => {
  if (response.errors !== undefined && response.errors.length > 0) {
    return Result.fail(graphqlError())
  }

  const connection = response.data?.customer?.ordersCompleted

  return isPresent(connection) ? Result.succeed(connection) : Result.fail(completedOrdersUnavailable())
}

export const getCompletedOrders = (
  session: SessionSnapshot,
  input: unknown,
  cookieJarPort?: CookieJarPort
): Effect.Effect<GetCompletedOrdersResult, GetCompletedOrdersError, VoilaTransport> =>
  Effect.flatMap(Effect.fromResult(makeCompletedOrdersRequest(input)), (request) =>
    Effect.flatMap(
      requestVoilaJson(RawCompletedOrdersGraphqlResponseSchema, session, request, cookieJarPort),
      (result) =>
        Effect.flatMap(Effect.fromResult(getCompletedOrdersConnection(result.value)), (connection) =>
          Effect.map(Effect.fromResult(normalizeCompletedOrdersResponse(connection)), (value) => ({
            session: result.session,
            value
          }))
        )
    )
  )
