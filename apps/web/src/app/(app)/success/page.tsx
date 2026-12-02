import { OpeningNight } from "./opening-night";

export default async function SuccessPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout_id: string }>;
}) {
  const params = await searchParams;
  const checkout_id = params.checkout_id;

  return <OpeningNight checkoutId={checkout_id} />;
}
