import { schedulePost } from "@/lib/posts";
import { api } from "@/lib/session";

export const POST = api(async (req, s) => schedulePost(s.userId, await req.json()));
