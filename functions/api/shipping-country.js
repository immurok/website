// Only return the country code needed to preselect a shipping destination.
export function onRequestGet({ request }) {
  return Response.json({ country: request.cf?.country || '' }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
