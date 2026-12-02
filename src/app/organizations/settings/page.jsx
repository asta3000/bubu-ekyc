import { AccessDenied } from "@/components/Messages";
import { PageTitle } from "@/components/Titles";
import { requireOrgAdminPage } from "@/lib/organization-access";
import { getOrganizationMatching, pickMatchingValues } from "@/lib/screening/matching-settings";
import OrganizationMatchingSettings from "./matching-settings";

export const metadata = { title: "Тохиргоо" };

const PAGE = {
  title: "Тохиргоо",
  description: "Хориг тулгалтын онооны тохиргоо: системийнхийг эсвэл байгууллагынхаа өөрийнхийг ашиглана.",
};

// Байгууллагын тохиргоо (ORG_ADMIN)
const SettingsPage = async () => {
  const { organization, accessError } = await requireOrgAdminPage();
  if (accessError) return <AccessDenied {...PAGE} error={accessError} />;
  const { useOwn, own, system, updatedAt } = await getOrganizationMatching(organization.id);

  return (
    <>
      <PageTitle {...PAGE} />
      <OrganizationMatchingSettings
        useOwn={useOwn}
        own={own}
        system={pickMatchingValues(system)}
        updatedAt={updatedAt?.toISOString() ?? null}
      />
    </>
  );
};

export default SettingsPage;
