import { cache } from "react";

import { readBook } from "./postgres";

export const readPublicBook = cache(() => readBook());
