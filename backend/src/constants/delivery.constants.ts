/**
 * End-user notice rendered in the chat when a transport failed to deliver a
 * BOT message (design D13). Human language only: the technical error text
 * stays admin-only (MessageDeliveryError.error and the admin DTOs) and must
 * never leak into user-side contracts — the mapping schemas derive this
 * notice from the mere presence of failure rows, never from their content.
 */
export const DELIVERY_FAILURE_NOTICE =
  'Не удалось доставить сообщение. Мы уже занимаемся этим.';
