import { changePost } from "@/lib/posts";
import { api } from "@/lib/session";

export const PATCH = api<{ id: string }>(async (req, s, p) => changePost(s.userId, p.id, await req.json()));
