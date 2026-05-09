const swaggerJsdoc = require('swagger-jsdoc');

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Retry Service API',
      version: '1.0.0',
      description: 'API documentation for Retry Service',
    },
    servers: [
      {
        url: 'http://localhost:3000',
      },
    ],
  },

  apis: ['./src/routes/*.js'], // swagger comments location
};

const swaggerSpec = swaggerJsdoc(options);

module.exports = swaggerSpec;