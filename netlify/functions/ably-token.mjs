import Ably from "ably";

export default async (request) => {
  const url = new URL(request.url);
  const name = (url.searchParams.get("name") || "").trim().slice(0, 40);
  if (!name) return new Response("اسم الموظف مطلوب", { status: 400 });

  const key = process.env.ABLY_API_KEY;
  if (!key) return new Response("إعداد الاتصال غير مكتمل", { status: 503 });

  try {
    const rest = new Ably.Rest({ key });
    const tokenRequest = await rest.auth.createTokenRequest({
      clientId: name,
      capability: { "office-alerts": ["publish", "subscribe", "presence"] },
      ttl: 60 * 60 * 1000
    });
    return Response.json(tokenRequest, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response("تعذر تجهيز الاتصال", { status: 500 });
  }
};
