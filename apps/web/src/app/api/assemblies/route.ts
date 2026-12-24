import { proxyAssemblies } from "./proxy";

export async function GET(request: Request) {
  return proxyAssemblies(request, []);
}

export async function POST(request: Request) {
  return proxyAssemblies(request, []);
}
