import { expect, test, type Page } from "@playwright/test";

const requireAuth = process.env.E2E_REQUIRE_AUTH === "1";

async function signUpViaUi(
  page: Page,
  user: { name: string; email: string; password: string },
): Promise<void> {
  await page.getByRole("button", { name: "تسجيل الدخول" }).click();
  await page.getByRole("button", { name: "حساب جديد" }).click();
  const authForm = page.locator("form").filter({ hasText: "إنشاء حساب" });
  await authForm.getByPlaceholder("الاسم").fill(user.name);
  await authForm.getByPlaceholder("email@example.com").fill(user.email);
  await authForm.getByPlaceholder("كلمة المرور").fill(user.password);
  await authForm.getByRole("button", { name: "إنشاء حساب" }).click();

  await expect(page.locator("header").getByText(user.name, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "خروج" })).toBeVisible();
  await expect(page.getByText("تعذّر الاتصال بخادم API")).toHaveCount(0);
}

test("full studio workflow: tenant, content type, entries, workflow, versions, preview, media, plugins, dx, governance", async ({
  page,
}) => {
  const uniqueSuffix = Date.now().toString(36);
  const tenantSlug = `e2e-${uniqueSuffix}`;
  const tenantName = "استوديو E2E";
  const authUser = {
    name: "E2E Admin",
    email: `e2e-${uniqueSuffix}@lubarchy.test`,
    password: "TestPassword123!",
  };

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Lubarchy CMS" })).toBeVisible();

  if (requireAuth) {
    await signUpViaUi(page, authUser);
    // Confirm Better Auth session cookie persists across full reload.
    await page.reload();
    await expect(page.locator("header").getByText(authUser.name, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "خروج" })).toBeVisible();
  } else {
    await expect(page.getByText("تعذّر الاتصال بخادم API")).toHaveCount(0);
  }

  // Create Tenant
  await page.getByRole("button", { name: "+ مساحة عمل جديدة" }).click();
  const tenantForm = page.locator("form").filter({ hasText: "المعرّف (Slug)" });
  await tenantForm.getByPlaceholder("مثال: لوبارشي").fill(tenantName);
  await tenantForm.getByPlaceholder("lubarchy-web").fill(tenantSlug);
  await tenantForm.getByRole("button", { name: "إنشاء" }).click();

  const workspaceSelect = page.getByLabel("اختر مساحة العمل");
  await expect(workspaceSelect).toBeVisible();
  await expect(workspaceSelect).toHaveValue(tenantSlug);
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/builder$`));
  await expect(page.getByRole("heading", { name: "إنشاء نوع محتوى جديد" })).toBeVisible();

  // Content Type Builder
  const builderForm = page.locator("form").filter({ hasText: "حفظ نوع المحتوى" });
  await builderForm.getByPlaceholder("المقالات").fill("المقالات");
  await builderForm.getByPlaceholder("articles").fill("articles");

  const keyInputs = builderForm.getByPlaceholder("key (مثال: title)");
  const labelInputs = builderForm.getByPlaceholder("الاسم الظاهر");
  await keyInputs.nth(0).fill("title");
  await labelInputs.nth(0).fill("العنوان");
  await builderForm.getByRole("checkbox").nth(0).check();

  await builderForm.getByRole("button", { name: "+ إضافة حقل" }).click();
  await keyInputs.nth(1).fill("body");
  await labelInputs.nth(1).fill("المحتوى");
  // First select inside builderForm is kind (collection/singleton); field type selects follow.
  await builderForm.locator("select").nth(2).selectOption("richtext");

  await builderForm.getByRole("button", { name: "حفظ نوع المحتوى" }).click();

  const aside = page.locator("aside");
  await expect(aside.getByRole("link", { name: /المقالات/ })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/content/articles$`));
  const entryForm = page.locator("form").filter({ hasText: "إضافة سجل" });
  await expect(entryForm).toBeVisible();

  // Entry CRUD + Workflow + Versioning + Rollback
  await entryForm.locator('input[type="text"]').fill("أول مقال E2E");
  await entryForm.locator("textarea").fill("محتوى تجريبي للاختبار");
  await entryForm.getByRole("button", { name: "إضافة سجل" }).click();

  const entryCard = page
    .locator("main section")
    .nth(1)
    .locator("div.space-y-3.rounded-lg")
    .filter({ hasText: "أول مقال E2E" })
    .first();
  await expect(entryCard).toBeVisible();
  await expect(entryCard.getByText("draft", { exact: true })).toBeVisible();
  await expect(entryCard.getByText("v1", { exact: true })).toBeVisible();

  await entryCard.getByRole("button", { name: "نشر" }).click();
  await expect(entryCard.getByText("published", { exact: true })).toBeVisible();
  await expect(entryCard.getByText("v2", { exact: true })).toBeVisible();

  await entryCard.getByRole("button", { name: "الإصدارات" }).click();
  await expect(entryCard.getByText("سجل الإصدارات (2)")).toBeVisible();
  await entryCard.getByRole("button", { name: "استرجاع" }).click();
  await expect(entryCard.getByText("v3", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("تم استرجاع المحتوى إلى الإصدار v1")).toBeVisible();

  // Live Preview popup
  const [previewPage] = await Promise.all([
    page.waitForEvent("popup"),
    entryCard.getByRole("button", { name: "معاينة" }).click(),
  ]);
  await expect(previewPage).toHaveURL(/\/preview\?token=/);
  await expect(previewPage.getByText("معاينة مباشرة (Live Preview)")).toBeVisible();
  await expect(previewPage.getByText("أول مقال E2E")).toBeVisible();
  await previewPage.close();

  // Media Library
  await aside.getByRole("link", { name: /مكتبة الوسائط \(Media\)/ }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/media$`));
  const folderForm = page.locator("form").filter({ hasText: "+ مجلد" });
  await folderForm.getByPlaceholder("اسم مجلد جديد").fill("banners");
  await folderForm.getByRole("button", { name: "+ مجلد" }).click();
  await expect(page.getByRole("button", { name: "/banners" })).toBeVisible();

  // Plugins
  await aside.getByRole("link", { name: /الإضافات \(Plugins\)/ }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/plugins$`));
  await expect(page.getByText("SEO Suite")).toBeVisible();
  await expect(page.getByText("Page & Block Builder")).toBeVisible();
  await expect(page.getByText("Webhooks Dispatcher")).toBeVisible();

  // DX (API Keys + OpenAPI + TS Types)
  await aside.getByRole("link", { name: /المطورين وAPI \(DX\)/ }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/dx$`));
  const apiKeyForm = page.locator("form").filter({ hasText: "إنشاء مفتاح" });
  await apiKeyForm.getByPlaceholder("موقع الويب الرئيسي").fill("E2E Delivery Key");
  await apiKeyForm.getByRole("button", { name: "إنشاء مفتاح" }).click();
  await expect(page.locator("code").filter({ hasText: /^lbcms_/ }).first()).toBeVisible();

  const dxPre = page.locator("main pre").first();
  await expect(dxPre).toContainText('"3.1.0"');
  await page.getByRole("button", { name: "TypeScript Types" }).click();
  await expect(dxPre).toContainText("interface ArticlesFields");

  // Governance (RBAC & Audit) + deep-link reload check
  await aside.getByRole("link", { name: /الأمان والتدقيق \(RBAC & Audit\)/ }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/governance$`));
  await expect(page.getByRole("heading", { name: "الأعضاء والأدوار (RBAC)" })).toBeVisible();
  await expect(page.getByText("tenant.created")).toBeVisible();
  await expect(page.getByText("content_type.created")).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(new RegExp(`/t/${tenantSlug}/governance$`));
  await expect(page.getByRole("heading", { name: "الأعضاء والأدوار (RBAC)" })).toBeVisible();
  await expect(page.getByText("tenant.created")).toBeVisible();

  // Sign-out & Sign-in persistence (production / auth-enabled runs)
  if (requireAuth) {
    await page.getByRole("button", { name: "خروج" }).click();
    await expect(page.getByRole("button", { name: "تسجيل الدخول" })).toBeVisible();
    await expect(page.getByLabel("اختر مساحة العمل")).toHaveCount(0);

    await page.getByRole("button", { name: "تسجيل الدخول" }).click();
    const loginForm = page.locator("form").filter({ hasText: "حساب جديد" });
    await loginForm.getByRole("button", { name: "دخول" }).first().click();
    await loginForm.getByPlaceholder("email@example.com").fill(authUser.email);
    await loginForm.getByPlaceholder("كلمة المرور").fill(authUser.password);
    await loginForm.locator('button[type="submit"]').click();

    await expect(page.locator("header").getByText(authUser.name, { exact: true })).toBeVisible();
    await expect(page.getByLabel("اختر مساحة العمل")).toHaveValue(tenantSlug);
  }
});
