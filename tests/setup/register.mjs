// Loaded with `node --import` by `npm test`. Lets tests import app modules
// that use the "@/..." path alias and extensionless imports, as Next.js does.
import { register } from "node:module";

register("./resolve.mjs", import.meta.url);
