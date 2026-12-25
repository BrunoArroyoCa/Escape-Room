//Error de negocio que el endpoint devuelve como 409 (conflicto)
export class ConflictError extends Error {}

//Datos de entrada que no valen: el endpoint devuelve 400
export class BadRequestError extends Error {}
