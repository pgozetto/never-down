import "server-only";
import type { Platform } from "../schema";
import { instagram } from "./instagram";
import { tiktok } from "./tiktok";
import { youtube } from "./youtube";
import type { Connector } from "./types";

export const connectors: Record<Platform, Connector> = { instagram, tiktok, youtube };
