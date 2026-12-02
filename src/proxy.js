import { NextResponse } from "next/server";
import { auth } from "@/auth";

// Нэвтэрсэн хэрэглэгч орох шаардлагагүй хуудсууд
const AUTH_PAGES = ["/login", "/register", "/recovery"];

// Session шаардахгүй замууд: Auth.js, бүртгэл, нууц үг сэргээх API,
// Vercel Cron (CRON_SECRET-ээр өөрөө шалгана), QPay callback (QPay-ээс өөрөөс нь шалгана),
// хэвлэсэн баримт шалгах (QR-ын гарын үсгээр шалгана), үйлчилгээний нөхцөл, нууцлалын бодлого, гарын авлага
const PUBLIC_PATHS = ["/api/auth", "/api/cron", "/api/payments/qpay/callback", "/verify", "/terms", "/privacy", "/guide"];

// Role-оор хамгаалах замууд. Илүү нарийн замыг эхэнд бичнэ.
const ROLE_RULES = [
  // Байгууллагын өөрийн жагсаалт: зөвхөн ORG_ADMIN (системийн ADMIN ч хандахгүй)
  { prefix: "/organizations/lists", roles: ["ORG_ADMIN"] },
  { prefix: "/api/organizations/lists", roles: ["ORG_ADMIN"] },
  // Байгууллагын хэрэглэгчдийг удирдах: зөвхөн ORG_ADMIN
  { prefix: "/organizations/users", roles: ["ORG_ADMIN"] },
  { prefix: "/api/organizations/users", roles: ["ORG_ADMIN"] },
  // Байгууллагын тайлан: зөвхөн ORG_ADMIN (системийн ADMIN /managements/reports-оос)
  { prefix: "/organizations/reports", roles: ["ORG_ADMIN"] },
  // Байгууллагын үйлдлийн түүх: зөвхөн ORG_ADMIN (системийн ADMIN /managements/audit-аас)
  { prefix: "/organizations/audit", roles: ["ORG_ADMIN"] },
  // Гэрээ бөглөж татах: зөвхөн ORG_ADMIN
  { prefix: "/api/organizations/contract", roles: ["ORG_ADMIN"] },
  { prefix: "/print/contract", roles: ["ORG_ADMIN"] },
  // Байгууллагын тохиргоо (тулгалтын онооны тохиргоо): зөвхөн ORG_ADMIN
  { prefix: "/organizations/settings", roles: ["ORG_ADMIN"] },
  { prefix: "/api/organizations/matching", roles: ["ORG_ADMIN"] },
  { prefix: "/admins", roles: ["ADMIN"] },
  { prefix: "/api/admins", roles: ["ADMIN"] },
  { prefix: "/managements", roles: ["ADMIN"] },
  { prefix: "/api/managements", roles: ["ADMIN"] },
  { prefix: "/organizations", roles: ["ADMIN", "ORGANIZATION", "ORG_ADMIN"] },
  { prefix: "/api/organizations", roles: ["ADMIN", "ORGANIZATION", "ORG_ADMIN"] },
];

// Нэвтэрсэн хэрэглэгч /login, /register-т ороход эрхийнх нь үндсэн хуудас руу
const ROLE_HOME = {
  ADMIN: "/managements",
  ORGANIZATION: "/organizations/match",
  ORG_ADMIN: "/organizations/match",
};

// Өөрийн хуудасгүй замуудын эхний хуудас
const INDEX_REDIRECTS = {
  "/managements": "/managements/operations",
  "/organizations": "/organizations/match",
};

const matches = (pathname, prefix) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

// auth() нь энд session cookie-г уншиж, access token дууссан бол
// refresh хийгээд шинэ cookie-г хариунд нэмж өгнө.
export const proxy = auth((request) => {
  const { pathname } = request.nextUrl;
  const user = request.auth?.user;
  const isApi = pathname.startsWith("/api");

  if (PUBLIC_PATHS.some((prefix) => matches(pathname, prefix))) {
    return NextResponse.next();
  }

  // Нэвтэрсний дараа client /login руу шилждэг тул энд эрхийнх нь хуудас руу явуулна
  if (AUTH_PAGES.some((prefix) => matches(pathname, prefix))) {
    return user ? NextResponse.redirect(new URL(ROLE_HOME[user.role], request.nextUrl)) : NextResponse.next();
  }

  // Нүүр хуудас "/" бол вэбсайт: нэвтэрсэн эсэхээс үл хамааран харуулна
  if (pathname === "/") return NextResponse.next();

  // Token байхгүй эсвэл хугацаа нь дууссан
  if (!user) {
    if (isApi) {
      return NextResponse.json({ error: "Нэвтрэх шаардлагатай" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", request.nextUrl));
  }

  const rule = ROLE_RULES.find(({ prefix }) => matches(pathname, prefix));
  if (rule && !rule.roles.includes(user.role)) {
    if (isApi) {
      return NextResponse.json({ error: "Хандах эрхгүй" }, { status: 403 });
    }
    return NextResponse.redirect(new URL(ROLE_HOME[user.role], request.nextUrl));
  }

  const redirectTo = INDEX_REDIRECTS[pathname];
  if (redirectTo) return NextResponse.redirect(new URL(redirectTo, request.nextUrl));

  return NextResponse.next();
});

export const config = {
  // Static файл, зурагнаас бусад бүх хүсэлт дээр ажиллана
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.[\\w]+$).*)"],
};
