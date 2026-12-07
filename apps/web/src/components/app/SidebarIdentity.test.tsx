import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { axe } from "vitest-axe";
import { SidebarIdentity } from "@/components/app/SidebarIdentity";
import type { Me } from "@/lib/auth-api";
import { identityName } from "@/test/identity-name";

const MOD: Me = {
  name: "Test Moderator",
  email: "moderator@hhd.local",
  roles: ["user", "moderator"],
  accountType: "user",
  accountTypeLocked: false,
  agentRevoked: false,
  signedInRecently: false,
};

function renderIdentity(me: Me = MOD, path = "/") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <aside>
        <SidebarIdentity me={me} />
      </aside>
    </MemoryRouter>,
  );
}

const identity = () => screen.getByRole("link", { name: /^Your account:/ });
/** The name's line without its visually hidden words. */
function visibleName(link: HTMLElement) {
  const line = link.querySelector("[data-identity-name]") as HTMLElement;
  return Array.from(line.childNodes)
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent)
    .join("");
}
const role = (link: HTMLElement) =>
  link.querySelector("[data-identity-role]") as HTMLElement;

afterEach(() => document.documentElement.removeAttribute("data-theme"));

describe("SidebarIdentity (CHG-074)", () => {
  it("AC-003-70 links to your account with the name and role", () => {
    renderIdentity();
    const link = screen.getByRole("link", {
      name: identityName("Test Moderator", "Moderator"),
    });
    expect(link).toHaveAttribute("href", "/account");
    expect(visibleName(link)).toBe("Test Moderator");
    expect(role(link)).toHaveTextContent(/^Moderator$/);
    const avatar = link.querySelector("[data-identity-avatar]") as HTMLElement;
    expect(avatar).toHaveTextContent("TM");
    expect(avatar).toHaveAttribute("aria-hidden", "true");
    expect(avatar).toHaveClass(
      "size-8",
      "rounded-full",
      "bg-secondary",
      "text-secondary-foreground",
    );
    // As wide as the nav items and at least 44 px tall, with their radius, hover and focus ring.
    expect(link).toHaveClass(
      "w-full",
      "min-h-11",
      "rounded-md",
      "hover:bg-muted",
      "focus-visible:outline-ring",
    );
  });

  it("AC-003-70 shows the name and role, never the email", () => {
    const { container } = renderIdentity();
    expect(container).not.toHaveTextContent("moderator@hhd.local");
    expect(container.innerHTML).not.toContain("moderator@hhd.local");
  });

  it.each([
    [["user"], "User"],
    [["user", "employee"], "Agent"],
    [["user", "moderator"], "Moderator"],
    [["user", "employee", "moderator", "admin"], "Admin"],
    [[], "User"],
  ])("AC-003-70 shows the highest role's label for %j", (roles, label) => {
    renderIdentity({ ...MOD, name: "Ada Lovelace", roles });
    expect(identity()).toHaveAccessibleName(
      identityName("Ada Lovelace", label),
    );
    expect(role(identity())).toHaveTextContent(new RegExp(`^${label}$`));
    expect(role(identity())).toHaveClass(
      "text-caption",
      "text-muted-foreground",
    );
  });

  it("AC-003-70 the role comes from roles, not the name", () => {
    renderIdentity({ ...MOD, name: "Admin", roles: ["user"] });
    expect(identity()).toHaveAccessibleName(identityName("Admin", "User"));
  });

  it("AC-003-70 renders a name with markup as text", () => {
    renderIdentity({ ...MOD, name: "<b>Bold</b> Bot", roles: ["user"] });
    const link = identity();
    expect(link.querySelector("b")).toBeNull();
    expect(visibleName(link)).toBe("<b>Bold</b> Bot");
  });

  it("AC-003-70 a long name wraps, it is not cut", () => {
    renderIdentity({
      ...MOD,
      name: "Supercalifragilisticexpialidocious Botington the Third of Many",
    });
    const name = identity().querySelector(
      "[data-identity-name]",
    ) as HTMLElement;
    expect(name).toHaveClass("text-label", "break-words");
    expect(name).not.toHaveClass("truncate");
  });

  it("AC-003-70 falls back to the icon with no letters", () => {
    renderIdentity({ ...MOD, name: "42 ??" });
    const avatar = identity().querySelector(
      "[data-identity-avatar]",
    ) as HTMLElement;
    expect(avatar.textContent).toBe("");
    expect(avatar.querySelector("svg")).not.toBeNull();
  });

  it("AC-003-70 is current on /account only", () => {
    const { unmount } = renderIdentity(MOD, "/account");
    expect(identity()).toHaveAttribute("aria-current", "page");
    expect(identity()).toHaveClass(
      "bg-sidebar-accent",
      "text-sidebar-accent-foreground",
    );
    unmount();
    for (const path of ["/", "/account-type", "/settings"]) {
      const view = renderIdentity(MOD, path);
      expect(identity()).not.toHaveAttribute("aria-current");
      expect(identity()).not.toHaveClass("bg-sidebar-accent");
      view.unmount();
    }
  });

  it("AC-003-70 has no axe violations in either theme", async () => {
    for (const dark of [false, true]) {
      if (dark) document.documentElement.setAttribute("data-theme", "dark");
      else document.documentElement.removeAttribute("data-theme");
      for (const path of ["/", "/account"]) {
        const view = renderIdentity(MOD, path);
        expect(
          await axe(view.container),
          `dark=${dark} path=${path}`,
        ).toHaveNoViolations();
        view.unmount();
      }
    }
  });
});
