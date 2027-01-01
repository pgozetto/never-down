import { z } from "zod";
import { api } from "@/lib/session";
import { checkVideo } from "@/lib/videos";

export const POST = api<{ id: string }>((_req, s, p) => checkVideo(s.userId, z.uuid().parse(p.id)));
