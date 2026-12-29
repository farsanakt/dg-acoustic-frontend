// src/api/equipmentApi.js
// Use the SAME axios instance your projectApi.js / calculationApi.js uses:
import api from "./axios";   // <- change this import to match projectApi.js

export const listEquipmentApi   = (projectId)            => api.get(`/projects/${projectId}/equipment`);
export const createEquipmentApi = (projectId, body)      => api.post(`/projects/${projectId}/equipment`, body);
export const updateEquipmentApi = (projectId, id, body)  => api.put(`/projects/${projectId}/equipment/${id}`, body);
export const deleteEquipmentApi = (projectId, id)        => api.delete(`/projects/${projectId}/equipment/${id}`);