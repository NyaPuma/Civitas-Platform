import { openDataAction, type OpenDataActionContext } from "../action";

export async function POST(
  request: Request,
  context: OpenDataActionContext,
) {
  return openDataAction(request, context, "withdraw");
}
