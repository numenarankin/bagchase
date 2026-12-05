import type { ReactNode } from "react";
import {
  Briefcase01,
  Columns03,
  Edit03,
  File02,
  Grid01,
  Mail01,
  Settings01,
  Share07,
  Sliders04,
  Target04,
} from "@untitledui/icons";
import { SparkleIcon } from "@/components/ai/sparkle-icon";

export type SidebarNavItem = {
  title: string;
  path?: string;
  icon?: ReactNode;
  isActive?: boolean;
  subItems?: SidebarNavItem[];
  /** A short tag after the title, e.g. "Beta". */
  badge?: string;
};

export type SidebarNavGroup = {
  label?: string;
  items: SidebarNavItem[];
};

export const navGroups: SidebarNavGroup[] = [
  {
    label: "Workspace",
    items: [
      {
        title: "Dashboard",
        path: "/",
        icon: <Grid01 strokeWidth={1.6} />,
      },
      {
        title: "Goals",
        path: "/goals",
        icon: <Target04 strokeWidth={1.6} />,
      },
      {
        title: "Orion",
        path: "/orion",
        icon: <SparkleIcon />,
      },
      {
        title: "Jobs",
        path: "/jobs",
        icon: <Briefcase01 strokeWidth={1.6} />,
      },
      {
        title: "Pipeline",
        path: "/pipeline",
        icon: <Columns03 strokeWidth={1.6} />,
      },
      {
        title: "Inbox",
        path: "/inbox",
        icon: <Mail01 strokeWidth={1.6} />,
      },
    ],
  },
  {
    label: "Toolkit",
    items: [
      {
        title: "Resumes",
        path: "/resumes",
        icon: <File02 strokeWidth={1.6} />,
      },
      {
        title: "Cover Letters",
        path: "/cover-letters",
        icon: <Edit03 strokeWidth={1.6} />,
      },
      {
        title: "Network",
        path: "/network",
        icon: <Share07 strokeWidth={1.6} />,
      },
      {
        title: "Config",
        path: "/config",
        icon: <Sliders04 strokeWidth={1.6} />,
      },
    ],
  },
];

export const footerNavLinks: SidebarNavItem[] = [];

/**
 * Routes reached from the profile menu rather than the sidebar, registered here
 * so `AppBreadcrumbs` can resolve their icon and title.
 */
export const unlistedNavLinks: SidebarNavItem[] = [
  {
    title: "Settings",
    path: "/settings",
    icon: <Settings01 strokeWidth={1.6} />,
  },
];

export const navLinks: SidebarNavItem[] = [
  ...navGroups.flatMap((group) =>
    group.items.flatMap((item) =>
      item.subItems?.length ? [item, ...item.subItems] : [item]
    )
  ),
  ...footerNavLinks,
  ...unlistedNavLinks,
];
