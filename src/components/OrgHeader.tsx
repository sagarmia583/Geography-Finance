import { Fragment, type ReactNode } from "react";
import type { OrgInfo } from "@/lib/config";

export function OrgHeader({
  orgInfo,
  variant = "print",
}: {
  orgInfo: OrgInfo;
  variant?: "dashboard" | "print";
}) {
  const dept = orgInfo.dept.trim();
  const college = orgInfo.college.trim();
  const phone = orgInfo.phone.trim();
  const email = orgInfo.email.trim();
  const web = orgInfo.web.trim();

  const contactItems: Array<{ key: string; node: ReactNode }> = [];
  if (phone) {
    contactItems.push({
      key: "phone",
      node: (
        <span>
          মোবাইল: <strong className="font-semibold text-foreground">{phone}</strong>
        </span>
      ),
    });
  }
  if (email) {
    contactItems.push({
      key: "email",
      node:
        variant === "dashboard" ? (
          <span>
            ই-মেইল:{" "}
            <a
              href={`mailto:${email}`}
              className="hover:underline font-medium"
              style={{ color: "#2563eb" }}
            >
              {email}
            </a>
          </span>
        ) : (
          <span>
            ই-মেইল:{" "}
            <span className="font-medium" style={{ color: "#2563eb" }}>
              {email}
            </span>
          </span>
        ),
    });
  }
  if (web) {
    contactItems.push({
      key: "web",
      node:
        variant === "dashboard" ? (
          <span>
            ওয়েব:{" "}
            <a
              href={web.startsWith("http") ? web : `https://${web}`}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline font-medium"
              style={{ color: "#2563eb" }}
            >
              {web}
            </a>
          </span>
        ) : (
          <span>
            ওয়েব:{" "}
            <span className="font-medium" style={{ color: "#2563eb" }}>
              {web}
            </span>
          </span>
        ),
    });
  }

  const isDashboard = variant === "dashboard";

  return (
    <>
      {dept ? (
        <h1
          className={
            isDashboard
              ? "mt-2 text-3xl sm:text-4xl font-black text-foreground tracking-tight"
              : "text-[27px] sm:text-[29px] font-black leading-tight tracking-tight text-foreground"
          }
        >
          {dept}
        </h1>
      ) : null}
      {college ? (
        <p
          className={
            isDashboard
              ? "mt-1 text-xl sm:text-2xl font-bold text-foreground/90"
              : "text-[19px] sm:text-[20px] font-bold leading-snug text-foreground/90 mt-1"
          }
        >
          {college}
        </p>
      ) : null}
      {contactItems.length > 0 ? (
        <p
          className={
            isDashboard
              ? "mt-3 flex items-center justify-center flex-wrap gap-x-2 text-sm font-medium text-foreground/80"
              : "mt-2 flex items-center justify-center flex-wrap gap-x-2 text-[12.5px] font-medium text-foreground/80"
          }
        >
          {contactItems.map((item, idx) => (
            <Fragment key={item.key}>
              {idx > 0 ? <span>•</span> : null}
              {item.node}
            </Fragment>
          ))}
        </p>
      ) : null}
    </>
  );
}
