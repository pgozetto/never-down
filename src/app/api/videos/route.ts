import { api } from "@/lib/session";
import { reserveVideo } from "@/lib/videos";

export const POST = api(async (req, s) => reserveVideo(s.userId, await req.json()));
