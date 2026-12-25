import express from "express";
import type { Request, Response } from "express";
import { registerAtlasApi } from "../server/_core/atlasApi.js";
import type { AtlasRouteRegistrar } from "../server/_core/atlasBotSync.js";
const app = express();
app.use(express.json({limit:"1mb"}));
registerAtlasApi(app as unknown as AtlasRouteRegistrar);
export default function handler(req:Request,res:Response){return app(req,res);}
