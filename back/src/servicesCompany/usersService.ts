import { listarUsuarios } from "../repositoryCompany/repositoryComp.ts";

//Usuarios

//GET /admin/users
export async function listarUsuariosAdmin() {
  return await listarUsuarios();
}
