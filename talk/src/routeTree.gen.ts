/* eslint-disable */
// Auto-generated route tree for Filenymous Talk.
// Routes: /, /cercle/$id, /nouveau, /profil, /rejoindre, /transparence

import { Route as rootRoute } from "./routes/__root";
import { Route as IndexRoute } from "./routes/index";
import { Route as CercleIdRoute } from "./routes/cercle.$id";
import { Route as NouveauRoute } from "./routes/nouveau";
import { Route as ProfilRoute } from "./routes/profil";
import { Route as RejoindreRoute } from "./routes/rejoindre";
import { Route as TransparenceRoute } from "./routes/transparence";

const IndexRouteUpdated = IndexRoute.update({
  id: "/",
  path: "/",
  getParentRoute: () => rootRoute,
} as any);

const CercleIdRouteUpdated = CercleIdRoute.update({
  id: "/cercle/$id",
  path: "/cercle/$id",
  getParentRoute: () => rootRoute,
} as any);

const NouveauRouteUpdated = NouveauRoute.update({
  id: "/nouveau",
  path: "/nouveau",
  getParentRoute: () => rootRoute,
} as any);

const ProfilRouteUpdated = ProfilRoute.update({
  id: "/profil",
  path: "/profil",
  getParentRoute: () => rootRoute,
} as any);

const RejoindreRouteUpdated = RejoindreRoute.update({
  id: "/rejoindre",
  path: "/rejoindre",
  getParentRoute: () => rootRoute,
} as any);

const TransparenceRouteUpdated = TransparenceRoute.update({
  id: "/transparence",
  path: "/transparence",
  getParentRoute: () => rootRoute,
} as any);

export interface FileRoutesByFullPath {
  "/": typeof IndexRouteUpdated;
  "/cercle/$id": typeof CercleIdRouteUpdated;
  "/nouveau": typeof NouveauRouteUpdated;
  "/profil": typeof ProfilRouteUpdated;
  "/rejoindre": typeof RejoindreRouteUpdated;
  "/transparence": typeof TransparenceRouteUpdated;
}

export interface FileRoutesByTo {
  "/": typeof IndexRouteUpdated;
  "/cercle/$id": typeof CercleIdRouteUpdated;
  "/nouveau": typeof NouveauRouteUpdated;
  "/profil": typeof ProfilRouteUpdated;
  "/rejoindre": typeof RejoindreRouteUpdated;
  "/transparence": typeof TransparenceRouteUpdated;
}

export interface FileRoutesById {
  __root__: typeof rootRoute;
  "/": typeof IndexRouteUpdated;
  "/cercle/$id": typeof CercleIdRouteUpdated;
  "/nouveau": typeof NouveauRouteUpdated;
  "/profil": typeof ProfilRouteUpdated;
  "/rejoindre": typeof RejoindreRouteUpdated;
  "/transparence": typeof TransparenceRouteUpdated;
}

export const routeTree = rootRoute
  .addChildren([
    IndexRouteUpdated,
    CercleIdRouteUpdated,
    NouveauRouteUpdated,
    ProfilRouteUpdated,
    RejoindreRouteUpdated,
    TransparenceRouteUpdated,
  ]);
