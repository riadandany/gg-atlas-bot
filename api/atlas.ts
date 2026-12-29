import express from "express";
import type { Request, Response } from "express";
import { registerAtlasApi } from "../server/_core/atlasApi.js";
const app = express();
app.set("trust proxy", 1);
app.use(express.json({limit:"1mb"}));
registerAtlasApi(app);
export default function handler(req:Request,res:Response){return app(req,res);}
