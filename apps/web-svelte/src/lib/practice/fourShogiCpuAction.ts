import { chooseCpuAction } from "@tetraboard/four-shogi/cpu";
import { createCpuActionHandler } from "./cpuActionRequest.ts";

export const handleCpuActionRequest = createCpuActionHandler("four-shogi", chooseCpuAction);
