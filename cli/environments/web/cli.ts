// Its own module so the bindings are set before cli.js runs a command:
// imports evaluate in order, before the importing module's body.
import "./init-wasm.js";

export * from "../../cli.js";
