import { notifyPriceChanges } from "@/lib/billing/price-changes";
import { requireAdminApi } from "@/lib/session";

// Мэдээлээгүй бүх багцын үнийн өөрчлөлтийг байгууллагын админуудад нэг имэйлд багтааж илгээнэ
export async function POST() {
  const { error, session } = await requireAdminApi();
  if (error) return error;
  const { packages, sent } = await notifyPriceChanges(session.user);
  return Response.json({
    message: packages.length
      ? `${packages.length} багцын шинэ үнийг байгууллагын админуудад мэдээллээ (${sent} имэйл)`
      : "Мэдээлэх үнийн өөрчлөлт байхгүй байна",
  });
}
