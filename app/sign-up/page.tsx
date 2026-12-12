import { redirect } from "next/navigation";
import AuthPanel from "@/components/AuthPanel";
import ClearOfflineCacheOnMount from "@/components/ClearOfflineCacheOnMount";
import { loadHouseholdContext } from "@/lib/household";
import { safeNextPath } from "@/lib/safe-path";
import { appTitle } from "@/lib/brand";

export const metadata = { title: appTitle("Sign up") };

export default async function SignUpPage(props: PageProps<"/sign-up">) {
  const { next } = await props.searchParams;
  const target = safeNextPath(next);

  const { user } = await loadHouseholdContext();
  if (user) redirect(target);
  return (
    <>
      <ClearOfflineCacheOnMount />
      <AuthPanel mode="sign-up" next={target} />
    </>
  );
}
