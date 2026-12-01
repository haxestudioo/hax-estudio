import fotos from './fotos.mjs';
export default fotos;
export const config={path:'/api/fotos/face-ticket',rateLimit:{windowLimit:5,windowSize:60,aggregateBy:'ip',action:'rate_limit'}};
